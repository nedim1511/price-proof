module.exports = {
  apps: [
    {
      name: 'priceproofs-backend',
      cwd: '/var/www/priceproofs/backend',
      script: 'dist/server.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 3102,
        TRUST_PROXY: 'loopback',
      },
      max_memory_restart: '300M',
      out_file: '/var/log/pm2/priceproofs-out.log',
      error_file: '/var/log/pm2/priceproofs-err.log',
      merge_logs: true,
    },
  ],
};
