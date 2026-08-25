import { queryPineconeContent, generateEnhancedCourse } from '@/lib/course-builder-helpers'
import { COURSE_BUILDER_MAX_DURATION, createSSEStream, sseResponse } from '@/lib/course-builder-sse'

export const maxDuration = COURSE_BUILDER_MAX_DURATION
export const runtime = 'nodejs'

/** Phase 1: Pinecone + AI course structure (fresh 800s budget on Vercel Pro) */
export async function POST(request: Request) {
  const courseData = await request.json()

  const stream = createSSEStream(async (send, close) => {
    await send({
      type: 'progress',
      step: 'initializing',
      progress: 0,
      message: '🚀 Starting course creation (phase 1: AI content)...',
    })

    await send({
      type: 'progress',
      step: 'querying_pinecone',
      progress: 10,
      message: '🔍 Searching knowledge base for relevant content...',
    })

    const contentResult = await queryPineconeContent({
      title: courseData.title,
      description: courseData.description,
      duration: 3,
      difficulty: courseData.difficulty,
    })

    if (!contentResult.success) {
      throw new Error(contentResult.message || 'Failed to query course content')
    }

    await send({
      type: 'progress',
      step: 'content_found',
      progress: 20,
      message: `📊 Found ${contentResult.content.total} relevant documents`,
    })

    await send({
      type: 'progress',
      step: 'generating_content',
      progress: 30,
      message: '🤖 Generating comprehensive course structure and content...',
    })

    const generateResult = await generateEnhancedCourse({
      courseData,
      content: contentResult.content,
    })

    if (!generateResult.success) {
      throw new Error(generateResult.message || 'Failed to generate course structure')
    }

    await send({
      type: 'progress',
      step: 'content_generated',
      progress: 100,
      message: `✅ Generated ${generateResult.statistics.totalTopics} topics, ${generateResult.statistics.totalLessons} lessons, ${generateResult.statistics.totalQuizzes} quizzes`,
    })

    await send({
      type: 'complete',
      step: 'structure_ready',
      progress: 100,
      message: '✅ Course content generated. Publishing to Tutor LMS...',
      courseStructure: generateResult.courseStructure,
      statistics: generateResult.statistics,
      phase: 'structure',
    })
    close()
  })

  return sseResponse(stream)
}
