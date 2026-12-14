import fs from 'fs';
import path from 'path';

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
    if (!rapidApiKey && val) rapidApiKey = val;
  }
}

async function inspectIndeed() {
  console.log("\n=================== INSPECTING INDEED12 ===================");
  const url = "https://indeed12.p.rapidapi.com/jobs/search?query=software%20developer&locality=in&location=India";
  const res = await fetch(url, {
    headers: {
      'x-rapidapi-key': rapidApiKey,
      'x-rapidapi-host': 'indeed12.p.rapidapi.com'
    }
  });
  console.log("Indeed12 status:", res.status);
  const json = await res.json();
  console.log("Indeed12 keys:", Object.keys(json));
  console.log("Indeed12 count:", json.count);
  if (json.hits && json.hits.length > 0) {
    console.log("Indeed12 sample job keys:", Object.keys(json.hits[0]));
    console.log("Indeed12 sample job preview (metadata only):", {
      id: json.hits[0].id || json.hits[0].job_id,
      title: json.hits[0].title || json.hits[0].job_title,
      company_name: json.hits[0].company_name || json.hits[0].company,
      location: json.hits[0].location || json.hits[0].formatted_location,
      pub_date: json.hits[0].pub_date || json.hits[0].date
    });
  } else {
    console.log("Indeed12 hits is empty or not an array:", json.hits);
  }
}

async function inspectGlassdoor() {
  console.log("\n=================== INSPECTING GLASSDOOR ===================");
  const url = "https://glassdoor-real-time.p.rapidapi.com/jobs/search?keyword=software%20developer&location=India";
  const res = await fetch(url, {
    headers: {
      'x-rapidapi-key': rapidApiKey,
      'x-rapidapi-host': 'glassdoor-real-time.p.rapidapi.com'
    }
  });
  console.log("Glassdoor status:", res.status);
  const json = await res.json();
  console.log("Glassdoor top keys:", Object.keys(json));
  if (json.data) {
    console.log("Glassdoor data type:", typeof json.data, Array.isArray(json.data) ? `Array(${json.data.length})` : Object.keys(json.data));
    if (Array.isArray(json.data) && json.data.length > 0) {
      console.log("Glassdoor sample job keys:", Object.keys(json.data[0]));
    } else if (typeof json.data === 'object' && json.data !== null) {
      console.log("Glassdoor data inner keys:", Object.keys(json.data));
    }
  }
}

async function probeJSearchEndpoints() {
  console.log("\n=================== PROBING JSEARCH PATHS ===================");
  const candidates = [
    "",
    "/",
    "/search",
    "/job-search",
    "/jobs/search",
    "/v1/search",
    "/v2/search",
    "/api/search",
    "/api/v1/search",
    "/search-jobs"
  ];

  for (const p of candidates) {
    const url = `https://jsearch.p.rapidapi.com${p}?query=developer`;
    try {
      const res = await fetch(url, {
        headers: {
          'x-rapidapi-key': rapidApiKey,
          'x-rapidapi-host': 'jsearch.p.rapidapi.com'
        }
      });
      const txt = await res.text();
      let msg = "";
      try {
        const j = JSON.parse(txt);
        msg = j.message || JSON.stringify(j).slice(0, 80);
      } catch {
        msg = txt.slice(0, 80);
      }
      console.log(`Path "${p}": HTTP ${res.status} -> ${msg}`);
      if (res.status === 200) {
        console.log(`*** FOUND WORKING ENDPOINT: ${p} ***`);
        break;
      }
    } catch (e) {
      console.log(`Path "${p}": Error ${e.message}`);
    }
  }
}

async function main() {
  await inspectIndeed();
  await inspectGlassdoor();
  await probeJSearchEndpoints();
}

main();

