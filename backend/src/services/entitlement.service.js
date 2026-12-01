import Subscription from "../models/Subscription.js";
import WorkspaceMember from "../models/WorkspaceMember.js";
import Project from "../models/Project.js";
import Deployment from "../models/Deployment.js";
import ProjectFile from "../models/ProjectFile.js";
import AIExecution from "../models/AIExecution.js";
import { planService } from "./plan.service.js";
import { ApiError } from "../utils/ApiError.js";

export const entitlementService = {
  async getWorkspaceSubscription(workspaceId) {
    const subscription = await Subscription.findOne({
      workspace: workspaceId,
      status: { $in: ["active", "trialing", "past_due"] }
    });

    return subscription || null;
  },

  async getActivePlan(workspaceId) {
    const subscription = await this.getWorkspaceSubscription(workspaceId);

    if (!subscription) {
      return planService.getPlan("free");
    }

    return planService.getPlan(subscription.plan);
  },

  async getUsageLimits(workspaceId) {
    const plan = await this.getActivePlan(workspaceId);
    return plan ? plan.limits : null;
  },

  async getUsageSummary(workspaceId) {
    const subscription = await this.getWorkspaceSubscription(workspaceId);
    const plan = subscription ? planService.getPlan(subscription.plan) : planService.getPlan("free");
    const now = new Date();
    const periodStart = subscription?.currentPeriodStart || new Date(now.getFullYear(), now.getMonth(), 1);
    const workspaceFilter = { workspace: workspaceId };
    const periodFilter = { ...workspaceFilter, createdAt: { $gte: periodStart, ...(subscription?.currentPeriodEnd ? { $lt: subscription.currentPeriodEnd } : {}) } };

    const [projectCount, members, deploymentCount, storageResult] = await Promise.all([
      Project.countDocuments(workspaceFilter),
      WorkspaceMember.find({ ...workspaceFilter, status: "active" }).select("user").lean(),
      Deployment.countDocuments(periodFilter),
      ProjectFile.aggregate([
        { $match: workspaceFilter },
        { $group: { _id: null, bytes: { $sum: "$size" } } }
      ])
    ]);
    const memberIds = members.map((member) => member.user);
    const aiUsage = memberIds.length ? await AIExecution.aggregate([
      { $match: { owner: { $in: memberIds }, status: "completed", createdAt: periodFilter.createdAt } },
      { $group: { _id: null, tokens: { $sum: { $ifNull: ["$totalTokens", 0] } }, requests: { $sum: 1 } } }
    ]) : [];

    return {
      limits: Object.fromEntries(Object.entries(plan?.limits || {}).map(([key, value]) => [key, Number.isFinite(value) ? value : null])),
      status: {
        plan: subscription?.plan || "free",
        status: subscription?.status || "none",
        currentPeriodStart: periodStart,
        currentPeriodEnd: subscription?.currentPeriodEnd || null,
        cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd || false
      },
      usage: {
        projects: projectCount,
        teamMembers: members.length,
        aiCredits: aiUsage[0]?.tokens || 0,
        aiRequests: aiUsage[0]?.requests || 0,
        deployments: deploymentCount,
        storageBytes: storageResult[0]?.bytes || 0
      }
    };
  },

  async checkFeatureAccess(workspaceId, feature) {
    const plan = await this.getActivePlan(workspaceId);

    if (!plan) {
      throw new ApiError(403, "No active subscription found");
    }

    const limits = plan.limits;

    if (!limits || limits[feature] === undefined) {
      throw new ApiError(400, `Unknown feature: ${feature}`);
    }

    return limits[feature] > 0;
  },

  async checkResourceLimit(workspaceId, resource, currentUsage) {
    const limits = await this.getUsageLimits(workspaceId);

    if (!limits || limits[resource] === undefined) {
      throw new ApiError(400, `Unknown resource: ${resource}`);
    }

    const limit = limits[resource];

    if (limit === Infinity) {
      return { allowed: true, remaining: Infinity };
    }

    if (currentUsage >= limit) {
      throw new ApiError(403, "PLAN_LIMIT_EXCEEDED", [
        {
          path: resource,
          message: `Limit exceeded for ${resource}`,
          current: currentUsage,
          maximum: limit,
          plan: (await this.getActivePlan(workspaceId)).id
        }
      ]);
    }

    return {
      allowed: true,
      remaining: limit - currentUsage,
      current: currentUsage,
      maximum: limit
    };
  },

  async getSubscriptionStatus(workspaceId) {
    const subscription = await Subscription.findOne({
      workspace: workspaceId
    });

    if (!subscription) {
      return {
        plan: "free",
        status: "none",
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false
      };
    }

    return {
      plan: subscription.plan,
      status: subscription.status,
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      canceledAt: subscription.canceledAt
    };
  }
};
