import {defineConfig} from '@playwright/test';
const sample=process.env.PAYFENCE_E2E_SAMPLE==='1';
export default defineConfig({
 testDir:'./tests/e2e',
 use:{baseURL:'http://localhost:5173',launchOptions:process.env.PAYFENCE_CHROMIUM_PATH?{executablePath:process.env.PAYFENCE_CHROMIUM_PATH}:{}},
 webServer:{command:`npm run ${sample?'dev:sample':'dev'} -- --host localhost --port 5173 --strictPort`,url:'http://localhost:5173',reuseExistingServer:false,timeout:120000}
});
