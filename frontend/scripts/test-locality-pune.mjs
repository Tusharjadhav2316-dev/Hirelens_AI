import fs from 'fs';
import path from 'path';

const env = fs.readFileSync('.env.local', 'utf-8');
let key = null;
for (const line of env.split('\n')) {
  const [k, ...v] = line.trim().split('=');
  if (k === 'x-rapidapi-key' || k === 'x-api-key' || k === 'RAPIDAPI_KEY') {
    if (!key && v.join('=').trim()) key = v.join('=').trim();
  }
}

async function testLocality() {
  console.log("=== Testing Locality Query: Pune, Maharashtra, India ===\n");

  // 1. JSearch
  try {
    const res = await fetch("https://jsearch.p.rapidapi.com/search-v2?query=software%20developer%20in%20Pune&country=in&num_pages=1", {
      headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': 'jsearch.p.rapidapi.com' }
    });
    const j = await res.json();
    const count = j.data?.jobs?.length || 0;
    console.log(`[JSearch] Pune query: HTTP ${res.status}, jobs found: ${count}`);
    if (count > 0) {
      console.log(`  Sample 1: "${j.data.jobs[0].job_title}" at "${j.data.jobs[0].employer_name}" (${j.data.jobs[0].job_city || j.data.jobs[0].job_location})`);
    }
  } catch (e) {
    console.log(`[JSearch] Error:`, e.message);
  }

  // 2. Indeed12
  try {
    const res = await fetch("https://indeed12.p.rapidapi.com/jobs/search?query=software%20developer&location=Pune&locality=in", {
      headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': 'indeed12.p.rapidapi.com' }
    });
    const j = await res.json();
    const count = j.hits?.length || 0;
    console.log(`[Indeed12] Pune query: HTTP ${res.status}, jobs found: ${count}`);
    if (count > 0) {
      console.log(`  Sample 1: "${j.hits[0].title}" at "${j.hits[0].company_name}" (${j.hits[0].location})`);
    }
  } catch (e) {
    console.log(`[Indeed12] Error:`, e.message);
  }

  // 3. Glassdoor Real-Time
  try {
    const res = await fetch("https://glassdoor-real-time.p.rapidapi.com/jobs/search?query=software%20developer&location=Pune", {
      headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': 'glassdoor-real-time.p.rapidapi.com' }
    });
    const j = await res.json();
    const count = j.data?.jobListings?.length || 0;
    console.log(`[Glassdoor] Pune query: HTTP ${res.status}, jobs found: ${count}, total in city: ${j.data?.totalJobsCount || 0}`);
    if (count > 0) {
      const jv = j.data.jobListings[0].jobview;
      console.log(`  Sample 1: "${jv.job?.jobTitleText || jv.header?.normalizedJobTitle}" at "${jv.header?.employer?.name}" (${jv.header?.locationName})`);
    }
  } catch (e) {
    console.log(`[Glassdoor] Error:`, e.message);
  }
}

testLocality();

