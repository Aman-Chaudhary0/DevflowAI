import mongoose from "mongoose";
import Subscription from "../models/Subscription.js";
import Invoice from "../models/Invoice.js";
import Payment from "../models/Payment.js";
import WebhookEvent from "../models/WebhookEvent.js";
import { razorpayProvider } from "../providers/razorpay.provider.js";
import { planService } from "./plan.service.js";
import { ApiError } from "../utils/ApiError.js";

export const billingService = {
  async createCheckout(workspaceId, planId) {
    if (!planService.isValidPlan(planId)) {
      throw new ApiError(400, "Invalid plan");
    }

    const plan = planService.getPlan(planId);
    if (plan.price <= 0) throw new ApiError(400, "The free plan does not require checkout");

    const existingSubscription = await Subscription.findOne({
      workspace: workspaceId
    });

    if (existingSubscription?.status === "active" && existingSubscription.plan === planId) {
      throw new ApiError(400, `Workspace is already subscribed to the ${plan.name} plan`);
    }
    const planRank = { free: 0, pro: 1, team: 2 };
    if (existingSubscription?.status === "active" && planRank[planId] < planRank[existingSubscription.plan]) {
      throw new ApiError(400, "Downgrades are not available through checkout. Choose a plan higher than the workspace's current plan.");
    }

    const order = await razorpayProvider.createOrder(
      plan.price,
      planId,
      workspaceId
    );

    return {
      keyId: razorpayProvider.getKeyId(),
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      planId,
      planName: plan.name
    };
  },

  async verifyPayment(workspaceId, orderId, paymentId, signature) {
    await razorpayProvider.verifyPaymentSignature(orderId, paymentId, signature);

    let [payment, order] = await Promise.all([
      razorpayProvider.getPayment(paymentId),
      razorpayProvider.getOrder(orderId)
    ]);

    if (payment.order_id !== order.id || order.id !== orderId) {
      throw new ApiError(400, "Payment does not match the checkout order");
    }
    if (String(order.notes?.workspace_id || "") !== String(workspaceId)) {
      throw new ApiError(403, "Checkout order belongs to a different workspace");
    }
    if (payment.notes?.workspace_id && String(payment.notes.workspace_id) !== String(workspaceId)) {
      throw new ApiError(403, "Payment belongs to a different workspace");
    }

    if (payment.status === "authorized") {
      payment = await razorpayProvider.capturePayment(paymentId, Number(payment.amount) / 100);
    }
    if (payment.status !== "captured") {
      throw new ApiError(400, "Payment not captured");
    }

    const planId = order.notes?.plan_id;
    if (!planId || !planService.isValidPlan(planId)) {
      throw new ApiError(400, "Invalid plan in payment");
    }
    if ((payment.notes?.plan_id && payment.notes.plan_id !== planId) || Number(order.amount) !== Number(payment.amount)) {
      throw new ApiError(400, "Checkout order does not match the selected plan");
    }

    const plan = planService.getPlan(planId);
    if (Number(payment.amount) !== plan.price * 100 || payment.currency !== "INR") {
      throw new ApiError(400, "Payment amount does not match the selected plan");
    }

    return this.activatePaidPlan({ workspaceId, planId, payment, orderId });
  },

  async activatePaidPlan({ workspaceId, planId, payment, orderId }) {
    const existingPayment = await Payment.findOne({ providerPaymentId: payment.id });
    if (existingPayment) {
      if (String(existingPayment.workspace) !== String(workspaceId)) {
        throw new ApiError(403, "Payment has already been applied to a different workspace");
      }
      const existingSubscription = await Subscription.findById(existingPayment.subscription);
      return { subscriptionId: existingSubscription?._id, plan: existingSubscription?.plan || planId, status: existingSubscription?.status || "active" };
    }

    const plan = planService.getPlan(planId);
    let subscription = await Subscription.findOne({ workspace: workspaceId });
    const periodStart = new Date();
    if (!subscription) {
      subscription = new Subscription({
        workspace: workspaceId,
        plan: planId,
        provider: "razorpay",
        providerCustomerId: String(workspaceId),
        status: "active",
        currency: "INR",
        amount: plan.price,
        currentPeriodStart: periodStart,
        currentPeriodEnd: new Date(periodStart.getTime() + 30 * 24 * 60 * 60 * 1000)
      });
    } else {
      subscription.plan = planId;
      subscription.status = "active";
      subscription.amount = plan.price;
      subscription.currency = payment.currency || "INR";
      subscription.currentPeriodStart = periodStart;
      subscription.currentPeriodEnd = new Date(periodStart.getTime() + 30 * 24 * 60 * 60 * 1000);
      subscription.cancelAtPeriodEnd = false;
      subscription.canceledAt = null;
    }
    await subscription.save();

    await Payment.create({
      workspace: workspaceId,
      subscription: subscription._id,
      provider: "razorpay",
      providerPaymentId: payment.id,
      providerOrderId: orderId,
      amount: Number(payment.amount) / 100,
      currency: payment.currency || "INR",
      status: "captured",
      methodType: payment.method || null,
      paidAt: new Date()
    });

    return { subscriptionId: subscription._id, plan: planId, status: "active" };
  },

  async getSubscription(workspaceId) {
    const subscription = await Subscription.findOne({
      workspace: workspaceId
    });

    if (!subscription) {
      return {
        plan: "free",
        status: "none"
      };
    }

    return {
      _id: subscription._id,
      plan: subscription.plan,
      status: subscription.status,
      amount: subscription.amount,
      currency: subscription.currency,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      canceledAt: subscription.canceledAt
    };
  },

  async changePlan(workspaceId, newPlanId) {
    if (!planService.isValidPlan(newPlanId)) {
      throw new ApiError(400, "Invalid plan");
    }

    throw new ApiError(400, `Changing to ${planService.getPlan(newPlanId).name} requires a verified Razorpay payment. Start checkout instead.`);
  },

  async cancelSubscription(workspaceId, atPeriodEnd = true) {
    const subscription = await Subscription.findOne({
      workspace: workspaceId,
      status: "active"
    });

    if (!subscription) {
      throw new ApiError(404, "No active subscription found");
    }

    if (atPeriodEnd) {
      subscription.cancelAtPeriodEnd = true;
    } else {
      subscription.status = "canceled";
      subscription.canceledAt = new Date();
    }

    await subscription.save();

    return {
      status: subscription.status,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd
    };
  },

  async resumeSubscription(workspaceId) {
    const subscription = await Subscription.findOne({
      workspace: workspaceId,
      cancelAtPeriodEnd: true
    });

    if (!subscription) {
      throw new ApiError(404, "No subscription to resume");
    }

    subscription.cancelAtPeriodEnd = false;
    await subscription.save();

    return {
      status: "active",
      cancelAtPeriodEnd: false
    };
  },

  async getInvoices(workspaceId, filters = {}) {
    const query = { workspace: workspaceId };
    const workspaceObjectId = new mongoose.Types.ObjectId(workspaceId);

    if (filters.status) {
      query.status = filters.status;
    }

    const [invoices, total, summaryRows] = await Promise.all([
      Invoice.find(query)
      .sort({ createdAt: -1 })
      .limit(filters.limit || 50)
      .skip(filters.skip || 0)
      .populate("subscription", "plan")
      .lean(),
      Invoice.countDocuments(query),
      Invoice.aggregate([
        { $match: { workspace: workspaceObjectId } },
        { $group: {
          _id: null,
          totalInvoices: { $sum: 1 },
          paidInvoices: { $sum: { $cond: [{ $eq: ["$status", "paid"] }, 1, 0] } },
          pendingInvoices: { $sum: { $cond: [{ $in: ["$status", ["draft", "open"]] }, 1, 0] } },
          totalSpent: { $sum: { $cond: [{ $eq: ["$status", "paid"] }, "$total", 0] } }
        } }
      ])
    ]);

    return {
      invoices,
      total,
      limit: filters.limit || 50,
      skip: filters.skip || 0,
      summary: summaryRows[0] || { totalInvoices: 0, paidInvoices: 0, pendingInvoices: 0, totalSpent: 0 }
    };
  },

  async getInvoice(workspaceId, invoiceId) {
    const invoice = await Invoice.findOne({
      _id: invoiceId,
      workspace: workspaceId
    });

    if (!invoice) {
      throw new ApiError(404, "Invoice not found");
    }

    return invoice;
  },

  async processWebhookEvent(eventData) {
    const { id: eventId, event: eventType, payload } = eventData;

    const existingEvent = await WebhookEvent.findOne({
      provider: "razorpay",
      eventId
    });

    if (existingEvent) {
      if (existingEvent.processingStatus === "processed") {
        return { status: "already_processed" };
      }

      if (existingEvent.processingStatus === "failed") {
        existingEvent.processingStatus = "pending";
        existingEvent.errorMessage = null;
      }
    } else {
      const webhookEvent = new WebhookEvent({
        provider: "razorpay",
        eventId,
        eventType,
        processingStatus: "pending"
      });
      await webhookEvent.save();
    }

    try {
      await this.handleWebhookEvent(eventType, payload);

      const webhookEvent = await WebhookEvent.findOne({
        provider: "razorpay",
        eventId
      });

      if (webhookEvent) {
        webhookEvent.processingStatus = "processed";
        webhookEvent.processedAt = new Date();
        await webhookEvent.save();
      }

      return { status: "processed" };
    } catch (error) {
      const webhookEvent = await WebhookEvent.findOne({
        provider: "razorpay",
        eventId
      });

      if (webhookEvent) {
        webhookEvent.processingStatus = "failed";
        webhookEvent.errorMessage = error.message;
        await webhookEvent.save();
      }

      throw error;
    }
  },

  async handleWebhookEvent(eventType, payload) {
    switch (eventType) {
      case "payment.captured":
        await this.handlePaymentCaptured(payload);
        break;
      case "payment.failed":
        await this.handlePaymentFailed(payload);
        break;
      case "invoice.paid":
        await this.handleInvoicePaid(payload);
        break;
      case "invoice.failed":
        await this.handleInvoiceFailed(payload);
        break;
      default:
        // Ignore unknown events
        break;
    }
  },

  async handlePaymentCaptured(payload) {
    const payment = payload.payment;
    if (!payment?.id || !payment.order_id) return;
    const order = await razorpayProvider.getOrder(payment.order_id);
    const workspaceId = order.notes?.workspace_id;
    const planId = order.notes?.plan_id;
    if (!workspaceId || !planService.isValidPlan(planId) || planId === "free") return;
    if (Number(order.amount) !== Number(payment.amount) || order.currency !== "INR" || payment.currency !== "INR" || Number(payment.amount) !== planService.getPlan(planId).price * 100) return;
    await this.activatePaidPlan({ workspaceId, planId, payment, orderId: payment.order_id });
  },

  async handlePaymentFailed(payload) {
    const { id: paymentId } = payload.payment;

    const payment = await Payment.findOne({
      providerPaymentId: paymentId
    });

    if (payment) {
      payment.status = "failed";
      payment.failureCode = payload.payment.error_code;
      payment.failureMessage = payload.payment.error_description;
      await payment.save();
    }
  },

  async handleInvoicePaid(payload) {
    const { id: invoiceId } = payload.invoice;

    const invoice = await Invoice.findOne({
      providerInvoiceId: invoiceId
    });

    if (invoice) {
      invoice.status = "paid";
      invoice.paidAt = new Date();
      await invoice.save();
    }
  },

  async handleInvoiceFailed(payload) {
    const { id: invoiceId } = payload.invoice;

    const invoice = await Invoice.findOne({
      providerInvoiceId: invoiceId
    });

    if (invoice) {
      invoice.status = "failed";
      await invoice.save();
    }
  }
};
