// Simple deployment configuration test script
// Run with: node test-deployment.js

import "dotenv/config";

const checks = {
  "NODE_ENV": process.env.NODE_ENV,
  "MONGO_URI": process.env.MONGO_URI ? "✓ Set" : "✗ Missing",
  "JWT_SECRET": process.env.JWT_SECRET ? "✓ Set" : "✗ Missing",
  "CLIENT_ORIGIN": process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN : "✗ Missing",
  "RAZORPAY_KEY_ID": process.env.RAZORPAY_KEY_ID ? "✓ Set (optional)" : "○ Not set (optional)",
};

console.log("\n=== Environment Configuration Check ===\n");

let hasErrors = false;
Object.entries(checks).forEach(([key, value]) => {
  const isError = typeof value === 'string' && value.includes('✗');
  if (isError) hasErrors = true;
  console.log(`${key}: ${value}`);
});

console.log("\n=== CORS Configuration ===\n");
if (process.env.CLIENT_ORIGIN) {
  const origin = process.env.CLIENT_ORIGIN;
  console.log("Allowed origin:", origin);
  
  // Check for common issues
  const warnings = [];
  if (origin.endsWith('/')) warnings.push("⚠️  Remove trailing slash from CLIENT_ORIGIN");
  if (!origin.startsWith('http')) warnings.push("⚠️  CLIENT_ORIGIN should start with http:// or https://");
  if (process.env.NODE_ENV === 'production' && origin.startsWith('http://')) {
    warnings.push("⚠️  Production should use https:// not http://");
  }
  
  if (warnings.length > 0) {
    console.log("\nWarnings:");
    warnings.forEach(w => console.log(w));
    hasErrors = true;
  } else {
    console.log("✓ CORS configuration looks good");
  }
} else {
  console.log("✗ CLIENT_ORIGIN not set - CORS will fail in production");
  hasErrors = true;
}

console.log("\n=== Cookie Configuration ===\n");
const isProd = process.env.NODE_ENV === 'production';
console.log("Cookie settings for NODE_ENV:", process.env.NODE_ENV || 'development');
console.log("- httpOnly: true");
console.log("- sameSite:", isProd ? "none (required for cross-origin)" : "lax");
console.log("- secure:", isProd ? "true (requires HTTPS)" : "false");
console.log("- maxAge: 7 days");

if (isProd) {
  console.log("\n⚠️  Production mode: Ensure your backend URL uses HTTPS");
  console.log("⚠️  Production mode: Frontend must send credentials: 'include'");
}

console.log("\n=== Database Connection ===\n");
if (process.env.MONGO_URI) {
  const uri = process.env.MONGO_URI;
  if (uri.includes('mongodb://127.0.0.1') || uri.includes('mongodb://localhost')) {
    console.log("⚠️  Using local MongoDB - this won't work on Render");
    console.log("    Use MongoDB Atlas or other cloud database");
    hasErrors = true;
  } else if (uri.includes('mongodb+srv://') || uri.includes('.goog:443')) {
    console.log("✓ Using cloud MongoDB (Atlas or Firestore)");
  } else {
    console.log("✓ MongoDB URI set");
  }
} else {
  console.log("✗ MONGO_URI not set");
  hasErrors = true;
}

console.log("\n=== JWT Configuration ===\n");
if (process.env.JWT_SECRET) {
  const secret = process.env.JWT_SECRET;
  if (secret === 'change-me' || secret === 'your-secret-here' || secret.length < 32) {
    console.log("⚠️  JWT_SECRET is weak or using default value");
    console.log("    Use a long random string (32+ characters)");
    hasErrors = true;
  } else {
    console.log("✓ JWT_SECRET set and appears strong");
  }
} else {
  console.log("✗ JWT_SECRET not set");
  hasErrors = true;
}

console.log("\n=== Summary ===\n");
if (hasErrors) {
  console.log("❌ Configuration has issues that need to be fixed");
  console.log("\nFor deployment:\n");
  console.log("1. Set CLIENT_ORIGIN to your Vercel URL");
  console.log("2. Use a cloud MongoDB (not localhost)");
  console.log("3. Ensure JWT_SECRET is secure");
  console.log("4. Set NODE_ENV=production on Render");
  process.exit(1);
} else {
  console.log("✅ Configuration looks good!");
  console.log("\nReminder for frontend (Vercel):");
  console.log("Set VITE_API_URL to your Render backend URL");
  process.exit(0);
}
