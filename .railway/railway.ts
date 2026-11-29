import { defineRailway, mongo, preserve, project, service, volume } from 'railway/iac';

export default defineRailway(() => {
  const database = mongo('qms-mongo');

  const api = service('qms-api', {
    rootDirectory: '/',
    build:
      'npm ci && npm run build --workspace=@qms/shared && npm run build --workspace=server',
    start: 'npm run start --workspace=server',
    healthcheck: '/api/health',
    volumeMounts: {
      '/data/storage': volume('qms-storage', { sizeMB: 5120 }),
    },
    env: {
      NODE_ENV: 'production',
      MONGODB_URI: database.env.MONGO_URL,
      STORAGE_DRIVER: 'local',
      STORAGE_LOCAL_DIR: '/data/storage',
      CLIENT_URL: preserve(),
      JWT_ACCESS_SECRET: preserve(),
      JWT_REFRESH_SECRET: preserve(),
      JWT_ACCESS_EXPIRES_IN: '15m',
      JWT_REFRESH_EXPIRES_IN: '7d',
      ENABLE_DEMO_LOGIN: 'false',
      SMTP_ENABLED: 'false',
    },
  });

  return project('mnu-qms-platform', {
    resources: [database, api],
  });
});
