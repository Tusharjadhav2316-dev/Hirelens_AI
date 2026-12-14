// Temporary Day 2 RapidAPI Provider Probe Harness
// strictly logs metadata, status, headers, and schemas — ZERO SECRETS PRINTED

import fs from 'fs';
import path from 'path';

// 1. Load keys from .env.local
const envPath = path.resolve('.env.local');
const envContent = fs.readFileSync(envPath, 'utf-8');

let rapidApiKey = null;
for (const line of envContent.split('\n')) {
  const trimmed = line.trim();
  if (trimmed.startsWith('#') || !trimmed.includes('=')) continue;
  const [k, ...v] = trimmed.split('=');
  const keyName = k.trim();
  const val = v.join('=').trim();
  if (keyName === 'x-rapidapi-key' || keyName === 'x-api-key' || keyName === 'RAPIDAPI_KEY') {
    if (!rapidApiKey && val) {
      rapidApiKey = val;
    }
  }
}

if (!rapidApiKey) {
  console.error("ERROR: No RapidAPI key found in .env.local");
  process.exit(1);
}

console.log("=== RapidAPI Key Loaded: [REDACTED length=" + rapidApiKey.length + "] ===");

async function probe(name, url, host, headers = {}) {
  const start = Date.now();
  console.log(`\n--------------------------------------------------`);
  console.log(`Probing: ${name}`);
  console.log(`URL: ${url}`);
  console.log(`Host: ${host}`);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'x-rapidapi-key': rapidApiKey,
        'x-rapidapi-host': host,
        ...headers
      }
    });

    const elapsed = Date.now() - start;
    const status = res.status;
    const statusText = res.statusText;

    // Capture rate-limit headers
    const rateLimitHeaders = {};
    for (const [hk, hv] of res.headers.entries()) {
      if (hk.toLowerCase().includes('ratelimit') || hk.toLowerCase().includes('rapidapi') || hk.toLowerCase().includes('quota')) {
        rateLimitHeaders[hk] = hv;
      }
    }

    const contentType = res.headers.get('content-type') || '';
    let body = null;
    let jsonKeys = [];
    let resultCount = 0;
    let sampleKeys = [];

    if (contentType.includes('application/json')) {
      body = await res.json();
      if (typeof body === 'object' && body !== null) {
        jsonKeys = Object.keys(body);
        if (Array.isArray(body)) {
          resultCount = body.length;
          if (body[0] && typeof body[0] === 'object') sampleKeys = Object.keys(body[0]);
        } else if (Array.isArray(body.data)) {
          resultCount = body.data.length;
          if (body.data[0] && typeof body.data[0] === 'object') sampleKeys = Object.keys(body.data[0]);
        } else if (Array.isArray(body.results)) {
          resultCount = body.results.length;
          if (body.results[0] && typeof body.results[0] === 'object') sampleKeys = Object.keys(body.results[0]);
        } else if (Array.isArray(body.jobs)) {
          resultCount = body.jobs.length;
          if (body.jobs[0] && typeof body.jobs[0] === 'object') sampleKeys = Object.keys(body.jobs[0]);
        }
      }
    } else {
      const text = await res.text();
      body = text.slice(0, 300);
    }

    console.log(`Result: HTTP ${status} ${statusText} in ${elapsed}ms`);
    console.log(`Rate Limit Headers:`, rateLimitHeaders);
    console.log(`Top-level Keys:`, jsonKeys);
    console.log(`Detected Items Count:`, resultCount);
    if (sampleKeys.length > 0) {
      console.log(`Sample Item Fields:`, sampleKeys);
    }
    if (status >= 400) {
      console.log(`Error Response Body:`, typeof body === 'object' ? JSON.stringify(body).slice(0, 300) : body);
    }

    return {
      name,
      status,
      elapsed,
      rateLimitHeaders,
      jsonKeys,
      resultCount,
      sampleKeys,
      body: status >= 400 ? body : null
    };
  } catch (err) {
    console.error(`Fetch failed for ${name}:`, err.message);
    return { name, error: err.message };
  }
}

async function run() {
  console.log("Starting Day 2 RapidAPI Provider Probes...");

  // 1. JSearch
  await probe(
    "JSearch - Broad India Query",
    "https://jsearch.p.rapidapi.com/search?query=software%20developer%20in%20India&page=1&num_pages=1",
    "jsearch.p.rapidapi.com"
  );

  await probe(
    "JSearch - Pune / Locality Query",
    "https://jsearch.p.rapidapi.com/search?query=software%20developer%20in%20Pune,%20Maharashtra,%20India&page=1&num_pages=1",
    "jsearch.p.rapidapi.com"
  );

  // 2. Indeed (indeed12.p.rapidapi.com)
  // Let's test possible endpoints: /jobs/search, /jobsearch, /search
  await probe(
    "Indeed12 - /jobs/search",
    "https://indeed12.p.rapidapi.com/jobs/search?query=software%20developer&locality=in",
    "indeed12.p.rapidapi.com"
  );

  await probe(
    "Indeed12 - /jobsearch",
    "https://indeed12.p.rapidapi.com/jobsearch?keyword=software%20developer&location=India",
    "indeed12.p.rapidapi.com"
  );

  // 3. Glassdoor (glassdoor-real-time.p.rapidapi.com)
  // Let's test possible endpoints: /jobs/search, /search
  await probe(
    "Glassdoor - /jobs/search",
    "https://glassdoor-real-time.p.rapidapi.com/jobs/search?keyword=software%20developer&location=India",
    "glassdoor-real-time.p.rapidapi.com"
  );

  await probe(
    "Glassdoor - /search",
    "https://glassdoor-real-time.p.rapidapi.com/search?query=software%20developer&location=India",
    "glassdoor-real-time.p.rapidapi.com"
  );

  // 4. Missing key probe
  console.log(`\n--------------------------------------------------`);
  console.log(`Probing: JSearch with Missing Key (Negative Auth Test)`);
  try {
    const res = await fetch("https://jsearch.p.rapidapi.com/search?query=test", {
      headers: { 'x-rapidapi-host': 'jsearch.p.rapidapi.com' }
    });
    console.log(`Missing key response: HTTP ${res.status} ${res.statusText}`);
  } catch (e) {
    console.log(`Missing key caught:`, e.message);
  }

  console.log("\n================ Probe Complete ================");
}

run();

