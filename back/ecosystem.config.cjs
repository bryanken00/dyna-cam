// pm2 file for the API. NODE_ENV comes from back/.env, not from here (BUG-041): pm2's
// default `env` used to say "development", and a reload without --env production put a
// real server in development mode. The API refuses development mode on an https APP_URL
// (CR-054, utils/startupGuard.js).
//
// Deploys (push.sh, CR-054) start it with PM2_CWD=<REMOTE_DIR>/current: pm2 keeps that
// path through the link, so every reload runs the release the deploy switched to (without
// it pm2 would store the real release folder). PM2_NAME names the process (push.sh passes
// the existing name so the dev and prod APIs on one server keep theirs).
module.exports = {
  apps: [
    {
      name: process.env.PM2_NAME || "1342:api-dyna-cam",
      script: "./server/bin/www.js",
      ...(process.env.PM2_CWD ? { cwd: process.env.PM2_CWD } : {}),
      watch: false, // Disable watch for production
      autorestart: true, // Auto-restart on crash
      max_restarts: 10, // Max restarts within the time frame
      restart_delay: 5000, // Delay between restarts
      max_memory_restart: "1G",
    },
  ],
};
