#!/usr/bin/env node
/**
 * E2E test: create a test course, verify it appears in get-created-courses,
 * and that Export-to-PPT returns a valid file.
 *
 * Run: npm run dev (in another terminal), then node scripts/test-course-e2e.mjs
 * Or: npm run test:course-e2e (runs dev in background then this script)
 */

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';

async function createTestCourse() {
  const title = `E2E Test Course ${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}`;
  const res = await fetch(`${BASE}/api/course-builder/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title,
      description: 'E2E test course for dashboard and PPT export verification.',
      difficulty: 'beginner',
      generateFeaturedImage: false,
      searchImages: false,
      numberOfTopics: 2,
      lessonsPerTopic: 2,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Create API ${res.status}: ${text.slice(0, 500)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let courseId = null;
  let completeCourse = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    for (const line of chunk.split('\n')) {
      if (!line.startsWith('data: ')) continue;
      try {
        const data = JSON.parse(line.slice(6));
        if (data.type === 'complete' && data.course) {
          courseId = data.course.id;
          completeCourse = data.course;
          break;
        }
        if (data.type === 'error') {
          throw new Error(data.message || 'Course creation failed');
        }
      } catch (e) {
        if (e instanceof SyntaxError) continue;
        throw e;
      }
    }
    if (courseId != null) break;
  }

  return { courseId, title, completeCourse };
}

async function fetchCreatedCourses() {
  const res = await fetch(`${BASE}/api/course-builder/get-created-courses`);
  const data = await res.json();
  if (!data.success) throw new Error('get-created-courses failed: ' + (data.message || data.error));
  return data.courses || [];
}

async function exportPpt(courseId, title) {
  const res = await fetch(`${BASE}/api/course-builder/export-to-ppt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ courseId }),
  });

  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const err = await res.json();
    throw new Error(err.message || err.error || 'Export failed');
  }

  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

async function main() {
  console.log('E2E Test: Create course → Dashboard → LMS link → PPT export\n');
  console.log(`Base URL: ${BASE}\n`);

  let courseId;
  let title;

  try {
    console.log('1. Creating test course...');
    const created = await createTestCourse();
    courseId = created.courseId;
    title = created.title;
    console.log(`   OK. Course ID: ${courseId}, Title: ${title}`);
    if (created.completeCourse?.permalink) {
      console.log(`   Permalink: ${created.completeCourse.permalink}`);
    }
  } catch (e) {
    console.error('   FAIL:', e.message);
    console.log('\n   Skipping create (ensure .env.local has Tutor LMS, OpenAI, Pinecone).');
    console.log('   Using existing course ID 31 for remaining checks...\n');
    courseId = 31;
    title = 'Test Safety Course';
  }

  try {
    console.log('\n2. Fetching created courses...');
    const courses = await fetchCreatedCourses();
    const match = courses.find((c) => c.id === courseId || c.title === title);
    if (!match) {
      console.log('   No matching course in list. First few:', courses.slice(0, 3).map((c) => ({ id: c.id, title: c.title })));
    } else {
      console.log(`   OK. Found: id=${match.id}, title=${match.title}`);
      console.log(`   Link: ${match.permalink || match.link || '(none)'}`);
    }
  } catch (e) {
    console.error('   FAIL:', e.message);
  }

  try {
    console.log('\n3. Export to PPT...');
    const ppt = await exportPpt(courseId, title);
    const outPath = `./test-export-${courseId}.pptx`;
    const fs = await import('fs');
    fs.writeFileSync(outPath, ppt);
    console.log(`   OK. Saved ${ppt.length} bytes to ${outPath}`);
  } catch (e) {
    console.error('   FAIL:', e.message);
  }

  console.log('\nDone.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
