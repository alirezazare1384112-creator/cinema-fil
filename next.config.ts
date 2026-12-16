import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // خروجی مستقل (پوشه standalone با server.js و node_modules کوچک) برای
  // بسته‌بندی قابل‌حمل و اجرا روی سیستم دیگر بدون نصب Next — فقط node لازم دارد
  output: "standalone",
  // مسیر خروجی بیلد. پیش‌فرض .next است (همان چیزی که electron-builder و
  // `npm run build` انتظار دارند). لانچر سریع با NEXT_DIST_DIR=.next-prod
  // بیلد را جای دیگری می‌سازد تا بتواند هم‌زمان با یک `next dev` در حال اجرا
  // کار کند و سرور توسعه را قفل نکند.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // اجازه به درخواست‌های dev از 127.0.0.1 — بدون این، Next فقط localhost را
  // می‌پذیرد و باز کردن سایت با 127.0.0.1 باعث 403 شدن اسکریپت‌ها و
  // هایدریت‌نشدن ری‌اکت (کلیک‌های بی‌اثر) می‌شود.
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
