import { generateOneCourseTopic } from '@/lib/course-builder-helpers'
import { createSSEStream, sseResponse } from '@/lib/course-builder-sse'

export const maxDuration = 800
export const runtime = 'nodejs'

/** Generate a single topic (lessons + quiz) — one serverless invocation per topic */
export async function POST(request: Request) {
  const body = await request.json()
  const {
    courseData,
    contentSnippet,
    mappedDifficulty,
    topicNumber,
    topicOutline,
    previousTopics,
    lessonsPerTopic,
    totalTopics,
  } = body

  if (!courseData?.title || !topicNumber) {
    return new Response(JSON.stringify({ success: false, message: 'Missing courseData or topicNumber' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const stream = createSSEStream(async (send, close) => {
    await send({
      type: 'progress',
      step: 'generating_topic',
      progress: 10,
      message: `🤖 Generating topic ${topicNumber}/${totalTopics || topicNumber}...`,
    })

    const result = await generateOneCourseTopic({
      courseData,
      contentSnippet: contentSnippet || '',
      mappedDifficulty: mappedDifficulty || 'beginner',
      topicNumber: Number(topicNumber),
      topicOutline: topicOutline || [],
      previousTopics: previousTopics || [],
      lessonsPerTopic: Number(lessonsPerTopic) || 4,
      totalTopics: Number(totalTopics) || Number(topicNumber),
    })

    if (!result.success) {
      throw new Error(result.message || `Failed to generate topic ${topicNumber}`)
    }

    const lessonCount = result.topic?.lessons?.length || 0
    const questionCount = result.topic?.quiz?.questions?.length || 0

    await send({
      type: 'progress',
      step: 'topic_ready',
      progress: 100,
      message: `✅ Topic ${topicNumber} ready (${lessonCount} lessons, ${questionCount} quiz questions)`,
    })

    await send({
      type: 'complete',
      step: 'topic_ready',
      progress: 100,
      message: `✅ Topic ${topicNumber} complete`,
      phase: 'topic',
      topic: result.topic,
      topicNumber: Number(topicNumber),
    })
    close()
  })

  return sseResponse(stream)
}
