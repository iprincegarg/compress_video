module.exports = {
  apps: [{
    name: "video-compress",
    script: "./server/index.cjs",
    env: {
      NODE_ENV: "production",
      PORT: 3001
    }
  }]
}
