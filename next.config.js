const nextConfig = {
  reactStrictMode: true,
  // Keep `next dev` artifacts separate from `next build` output. Running a
  // production build while the dev server is open otherwise replaces its
  // server vendor chunks and can cause missing-module runtime errors.
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next"
};

module.exports = nextConfig;
