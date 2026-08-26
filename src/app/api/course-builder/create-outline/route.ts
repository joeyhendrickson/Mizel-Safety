import { prepareCourseOutline } from '@/lib/course-builder-helpers'
import { createSSEStream, sseResponse } from '@/lib/course-builder-sse'

export const maxDuration = 800
export const runtime = 'nodejs'

/** Outline phase: Pinecone + course metadata/topic outline only */
export async function POST(request: Request) {
  const courseData = await request.json()

  const stream = createSSEStream(async (send, close) => {
    await send({
      type: 'progress',
      step: 'initializing',
      progress: 0,
      message: '🚀 Starting course creation (outline phase)...',
    })

    await send({
      type: 'progress',
      step: 'querying_pinecone',
      progress: 20,
      message: '🔍 Searching knowledge base for relevant content...',
    })

    const result = await prepareCourseOutline({ courseData })

    if (!result.success) {
      throw new Error(result.message || 'Failed to prepare course outline')
    }

    await send({
      type: 'progress',
      step: 'outline_ready',
      progress: 100,
      message: `✅ Outline ready (${result.documentsFound} docs, ${result.numberOfTopics} topics planned)`,
    })

    await send({
      type: 'complete',
      step: 'outline_ready',
      progress: 100,
      message: '✅ Course outline ready. Generating topics one at a time...',
      phase: 'outline',
      courseMetadata: result.courseMetadata,
      topicOutline: result.topicOutline,
      contentSnippet: result.contentSnippet,
      mappedDifficulty: result.mappedDifficulty,
      numberOfTopics: result.numberOfTopics,
      lessonsPerTopic: result.lessonsPerTopic,
      documentsFound: result.documentsFound,
    })
    close()
  })

  return sseResponse(stream)
}
