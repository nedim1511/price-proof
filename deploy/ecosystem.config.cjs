module.exports = {
  apps: [
    {
      name: 'priceproof-backend',
      cwd: '/var/www/priceproof/backend',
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
      out_file: '/var/log/pm2/priceproof-out.log',
      error_file: '/var/log/pm2/priceproof-err.log',
      merge_logs: true,
    },
  ],
};
