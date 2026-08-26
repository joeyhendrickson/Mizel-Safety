// Helper functions for course builder that can be called directly without HTTP
import OpenAI from 'openai'
import { Pinecone } from '@pinecone-database/pinecone'
import FormData from 'form-data'

/** Log for debugging. Console only (safe on Vercel/serverless read-only filesystem). */
function logDebug(message: string, data?: any) {
  console.log(`[course-builder-helpers] ${message}`, data ?? '')
}

/**
 * GPT-5.6 Terra for course generation (better structure fidelity than Luna).
 * reasoning_effort "none" keeps max_completion_tokens on visible JSON output.
 */
const COURSE_MODEL = 'gpt-5.6-terra' as const
const MAX_COMPLETION_TOKENS = 32767
/** Use multi-call when estimated output exceeds ~55% of model limit */
const MULTI_CALL_TOKEN_THRESHOLD = 18000

/** Match course-builder UI estimate (lessons + 20-question quizzes + metadata) */
function estimateCourseOutputTokens(numberOfTopics: number, lessonsPerTopic: number): number {
  const totalLessons = numberOfTopics * lessonsPerTopic
  const totalQuizzes = numberOfTopics
  return (
    totalLessons * 500 * 1.3 +
    totalQuizzes * 20 * 90 +
    5000 +
    numberOfTopics * 200
  )
}

function shouldUseMultiCall(numberOfTopics: number, lessonsPerTopic: number): boolean {
  const totalLessons = numberOfTopics * lessonsPerTopic
  return (
    totalLessons >= 12 ||
    estimateCourseOutputTokens(numberOfTopics, lessonsPerTopic) > MULTI_CALL_TOKEN_THRESHOLD
  )
}

/** Smaller batches when each topic carries more lessons/quiz content */
function getTopicsPerBatch(lessonsPerTopic: number): number {
  if (lessonsPerTopic >= 4) return 1
  if (lessonsPerTopic >= 3) return 2
  return 3
}

function courseStructureStats(courseStructure: { topics?: any[]; course?: { tags?: string[] } }) {
  const topics = Array.isArray(courseStructure.topics) ? courseStructure.topics : []
  return {
    totalTopics: topics.length,
    totalLessons: topics.reduce((sum: number, topic: any) => sum + (topic.lessons?.length || 0), 0),
    totalQuizzes: topics.filter((topic: any) => topic.quiz).length,
    totalQuestions: topics.reduce((sum: number, topic: any) => sum + (topic.quiz?.questions?.length || 0), 0),
    totalTags: courseStructure.course?.tags?.length || 0,
  }
}

function isCourseStructureIncomplete(
  stats: ReturnType<typeof courseStructureStats>,
  numberOfTopics: number,
  totalLessons: number
): boolean {
  return stats.totalTopics < numberOfTopics || stats.totalLessons < totalLessons
}

async function runInParallel<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  const queue = [...items]
  const runners = Array.from({ length: Math.min(concurrency, items.length || 1) }, async () => {
    while (queue.length > 0) {
      const item = queue.shift()
      if (item !== undefined) {
        await worker(item)
      }
    }
  })
  await Promise.all(runners)
}

function extractJsonObject(text: string): any {
  const trimmed = (text || '').trim()
  if (!trimmed) {
    throw new Error('Empty model response (no JSON content)')
  }

  try {
    return JSON.parse(trimmed)
  } catch {
    // Strip markdown fences if present
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim())
    }

    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1))
    }

    throw new Error('Model response was not valid JSON')
  }
}

interface CourseContent {
  text: string
  fileName: string
  score: number
  fileId: string
  mimeType: string
}

export async function queryPineconeContent(params: {
  title: string
  description: string
  duration: number
  difficulty: string
}) {
  try {
    console.log('🔍 Querying Pinecone for course:', params.title)
    
    const pinecone = new Pinecone({
      apiKey: process.env.PINECONE_API_KEY || ''
    })

    const indexName = process.env.PINECONE_INDEX || ''
    console.log('📊 Using Pinecone index:', indexName)
    
    const index = pinecone.index(indexName)
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })

    // Create embedding from course requirements
    const queryText = `${params.title}\n${params.description}\nDuration: ${params.duration} hours\nDifficulty: ${params.difficulty}`
    console.log('📝 Query text length:', queryText.length, 'characters')
    
    const embeddingResponse = await openai.embeddings.create({
      model: 'text-embedding-ada-002',
      input: queryText
    })

    const queryEmbedding = embeddingResponse.data[0].embedding
    console.log('🎯 Generated embedding with', queryEmbedding.length, 'dimensions')

    // Query Pinecone with the 'site' namespace (where your documents are stored)
    console.log('🔎 Querying Pinecone with namespace: site')
    const queryResponse = await index.namespace('site').query({
      vector: queryEmbedding,
      topK: 50, // Increased to get more comprehensive content from your 1000+ documents
      includeMetadata: true
    })

    console.log('📥 Pinecone returned', queryResponse.matches?.length || 0, 'matches')
    
    if (queryResponse.matches && queryResponse.matches.length > 0) {
      console.log('✅ First match score:', queryResponse.matches[0].score)
      console.log('📄 First match metadata keys:', Object.keys(queryResponse.matches[0].metadata || {}))
    }

    const allContent: CourseContent[] = queryResponse.matches.map((match: any) => ({
      text: match.metadata?.text || match.metadata?.content || '',
      fileName: match.metadata?.file_name || match.metadata?.fileName || match.metadata?.source || 'Unknown',
      score: match.score || 0,
      fileId: match.id || '',
      mimeType: match.metadata?.mime_type || match.metadata?.mimeType || ''
    })).filter(c => c.text.length > 0) // Only include matches with actual text

    console.log('✅ Extracted', allContent.length, 'content pieces with text')

    return {
      success: true,
      content: {
        allContent,
        total: allContent.length
      }
    }
  } catch (error: any) {
    console.error('❌ Query content error:', error)
    return {
      success: false,
      message: 'Failed to query content',
      error: error.message
    }
  }
}

export async function generateEnhancedCourse(params: {
  courseData: any
  content: any
}) {
  try {
    const { courseData, content } = params
    
    const openaiApiKey = process.env.OPENAI_API_KEY
    if (!openaiApiKey) {
      return {
        success: false,
        message: 'Missing OpenAI API key'
      }
    }

    const openai = new OpenAI({ apiKey: openaiApiKey })

    const numberOfTopics = courseData.numberOfTopics || 6
    const lessonsPerTopic = courseData.lessonsPerTopic || 4
    const totalLessons = numberOfTopics * lessonsPerTopic
    const totalQuizzes = numberOfTopics

    // Handle case where no content was found
    const contentText = content.allContent && content.allContent.length > 0
      ? content.allContent.map((c: CourseContent) => `From ${c.fileName}: ${c.text}`).join('\n\n---\n\n')
      : 'No specific training materials found. Generate comprehensive content based on industry best practices and OSHA standards.'

    const difficultyMap: { [key: string]: string } = {
      'beginner': 'beginner',
      'intermediate': 'intermediate',
      'expert': 'expert'
    }
    const mappedDifficulty = difficultyMap[courseData.difficulty] || 'beginner'

    const systemPrompt = `You are an expert course designer and safety training specialist with deep knowledge of OSHA regulations, workplace safety, and adult learning principles. Create a comprehensive, professional course structure based on the provided training materials and course specifications.

You must respond with valid JSON only.

IMPORTANT: Generate a complete, COMPREHENSIVE course with:
1. Detailed course overview that captures the full scope and importance
2. Specific, measurable learning objectives (5-7 objectives)
3. Clear target audience identification (4-5 audience types)
4. Comprehensive course requirements and materials
5. In-depth topics with substantial, detailed lessons
6. Thorough quizzes with DIVERSE question types to truly assess mastery

CONTENT QUALITY STANDARDS:
- Lessons must be detailed, educational, and practical (400-600 words each)
- Include specific examples, procedures, regulations, and real-world applications
- Reference OSHA standards and regulations where applicable
- Use the provided training materials extensively to ensure accuracy
- Write at a professional level appropriate for workplace training
- Include practical tips, warnings, and best practices in lesson content
- CRITICAL: DO NOT use ANY markdown formatting symbols like asterisks, underscores, hash symbols, or code formatting - write ONLY plain text without any formatting symbols
- All text must be plain text only - no bold, italic, headers, code blocks, or any other markdown formatting

Question Type Guidelines:
- single_choice: Traditional multiple choice (one correct answer) - Use for factual knowledge
- true_false: True/False statements - Use for concept verification
- multiple_choice: Multiple correct answers - Use for comprehensive understanding
- open_ended: Short answer/essay - Use for critical thinking and application

Course Specifications:
- Title: ${courseData.title}
- Description: ${courseData.description}
- Difficulty: ${mappedDifficulty}
- Number of Topics: ${numberOfTopics}
- Lessons Per Topic: ${lessonsPerTopic}
- Total Lessons: ${totalLessons}
- Quizzes: ${totalQuizzes} (one per topic)
- Tags: 10 keyword tags to be generated

Generate content that is:
- Professional and educational
- Based on the provided training materials
- Appropriate for the specified difficulty level
- Comprehensive and detailed
- Industry-standard compliant`

    const userMessage = `Based on the course title "${courseData.title}" and description "${courseData.description}", create a complete course structure using the following training materials:

${contentText}

Generate a comprehensive course with the following structure:

1. Course Overview (detailed description of what students will learn)
2. Learning Objectives (5-7 specific, measurable objectives)
3. Target Audience (who should take this course)
4. Course Requirements (prerequisites and materials needed)
5. Course Materials (what's included)
6. Course Tags (exactly 10 keyword tags for discoverability and SEO)
7. Topics (exactly ${numberOfTopics} topics, each with a detailed title and comprehensive summary)
8. Lessons (exactly ${lessonsPerTopic} lessons per topic, each with a title and 400-600 words of detailed, educational content)
9. Quizzes (exactly ${totalQuizzes} quizzes - one per topic, with EXACTLY 20 questions each to thoroughly assess understanding)

Return the response as a JSON object with this exact structure:
{
  "course": {
    "title": "${courseData.title}",
    "description": "${courseData.description}",
    "difficulty": "${mappedDifficulty}",
    "duration": 8,
    "totalTopics": ${numberOfTopics},
    "totalLessons": ${totalLessons},
    "lessonsPerTopic": ${lessonsPerTopic},
    "totalQuizzes": ${totalQuizzes},
    "tags": ["tag1", "tag2", ... exactly 10 tags],
    "overview": "Detailed course overview...",
    "learningObjectives": ["Objective 1", "Objective 2", ...],
    "targetAudience": ["Audience 1", "Audience 2", ...],
    "requirements": ["Requirement 1", "Requirement 2", ...],
    "materialsIncluded": ["Material 1", "Material 2", ...]
  },
  "topics": [
    {
      "id": "topic-1",
      "title": "Topic Title",
      "summary": "Topic summary (2-3 sentences)...",
      "order": 1,
      "lessons": [
        {
          "id": "lesson-1-1",
          "title": "Comprehensive Lesson Title",
          "content": "Write 400-600 words of detailed, educational content covering: 1) Introduction and context, 2) Detailed explanations with specific examples, 3) Step-by-step procedures, 4) Relevant OSHA regulations and standards, 5) Real-world applications and case studies, 6) Safety best practices and warnings, 7) Practical implementation tips. Include specific details from the training materials provided.",
          "order": 1,
          "imageDescription": "Detailed description of relevant safety image"
        }
      ],
      "quiz": {
        "id": "quiz-1",
        "title": "Topic 1 Comprehensive Assessment",
        "description": "Thorough assessment covering all aspects of this topic",
        "questions": [
          {
            "id": "q1",
            "type": "single_choice",
            "question": "Detailed question about specific concept?",
            "options": ["Option A", "Option B", "Option C", "Option D"],
            "correctAnswer": 0,
            "explanation": "Detailed explanation referencing regulations and standards..."
          },
          ... create EXACTLY 20 questions total:
          - 8 single_choice questions (40%)
          - 5 true_false questions (25%)
          - 4 multiple_choice questions (20%)
          - 3 open_ended questions (15%)
          
          Ensure questions cover all lessons in the topic thoroughly.
        ]
      }
    }
  ]
}

IMPORTANT REQUIREMENTS:
- Create EXACTLY ${numberOfTopics} topics
- Create EXACTLY ${lessonsPerTopic} lessons per topic (total ${totalLessons} lessons)
- Create EXACTLY 1 quiz per topic (total ${totalQuizzes} quizzes)
- Create EXACTLY 10 keyword tags
- Each lesson must have 400-600 words of comprehensive, detailed content with examples and practical applications
- Each quiz must have exactly 20 questions with diverse types:
  * 40% single_choice (8 questions)
  * 25% true_false (5 questions)
  * 20% multiple_choice (4 questions)
  * 15% open_ended (3 questions)
- Base all content on the provided training materials from the knowledge base`

    // Use GPT-5.6 Terra for all courses
    console.log('🤖 Calling OpenAI to generate comprehensive course structure...')
    console.log(`📏 Generating ${numberOfTopics} topics with ${lessonsPerTopic} lessons each = ${totalLessons} total lessons`)
    console.log(`📝 Each lesson: 400-600 words | Each quiz: 20 questions`)
    console.log(`🤖 Using model: gpt-5.6-terra`)
    
    // Calculate estimated output tokens to determine if we need to split into multiple calls
    const estimatedOutputTokens = estimateCourseOutputTokens(numberOfTopics, lessonsPerTopic)

    // Check if course is too large for a single API call
    if (shouldUseMultiCall(numberOfTopics, lessonsPerTopic)) {
      console.log(`📊 Course is large (${Math.round(estimatedOutputTokens)} tokens, ${totalLessons} lessons). Splitting into multiple API calls...`)
      return await generateCourseInBatches({
        courseData,
        content,
        numberOfTopics,
        lessonsPerTopic,
        totalLessons,
        totalQuizzes,
        openai,
        contentText,
        mappedDifficulty
      })
    }

    // Single API call for smaller courses
    const maxTokens = Math.min(Math.max(estimatedOutputTokens * 1.2, 16384), MAX_COMPLETION_TOKENS)
    
    console.log(`📊 Estimated output tokens: ${Math.round(estimatedOutputTokens)} | Using max_completion_tokens: ${maxTokens}`)
    
    const completion = await openai.chat.completions.create({
      model: COURSE_MODEL,
      reasoning_effort: 'none',
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage }
      ],
      max_completion_tokens: maxTokens, // Dynamically adjusted based on course size
      response_format: { type: "json_object" }
    })
    console.log('✅ OpenAI response received')
    
    // Check if response was truncated
    const finishReason = completion.choices[0]?.finish_reason
    const usage = completion.usage as any
    console.log('🏁 Finish reason:', finishReason)
    console.log('📊 Usage:', {
      prompt: usage?.prompt_tokens,
      completion: usage?.completion_tokens,
      reasoning: usage?.completion_tokens_details?.reasoning_tokens,
      total: usage?.total_tokens,
    })
    
    if (finishReason === 'length') {
      console.error('⚠️ WARNING: OpenAI response was TRUNCATED due to max_completion_tokens limit!')
      console.error(`   This means the AI hit the ${maxTokens} token output limit.`)
      console.error('   Falling back to multi-call generation...')
      return await generateCourseInBatches({
        courseData,
        content,
        numberOfTopics,
        lessonsPerTopic,
        totalLessons,
        totalQuizzes,
        openai,
        contentText,
        mappedDifficulty
      })
    }

    const reply = completion.choices[0]?.message?.content || ''
    console.log('📄 Response length:', reply.length, 'characters')
    console.log('🔚 Response ends with:', reply.slice(-100))

    let courseStructure
    try {
      courseStructure = extractJsonObject(reply)
      console.log('✅ Successfully parsed JSON structure')
    } catch (parseError: any) {
      console.error('❌ Failed to parse course structure JSON:', parseError)
      console.error('📝 Response length:', reply.length)
      console.error('🔚 Last 200 chars:', reply.slice(-200))
      console.warn('⚠️ Falling back to multi-call generation after parse failure...')
      return await generateCourseInBatches({
        courseData,
        content,
        numberOfTopics,
        lessonsPerTopic,
        totalLessons,
        totalQuizzes,
        openai,
        contentText,
        mappedDifficulty
      })
    }

    if (!courseStructure.course || !courseStructure.topics) {
      return {
        success: false,
        message: 'Invalid course structure generated'
      }
    }

    // Remove markdown formatting from all text content
    const removeMarkdown = (text: string): string => {
      if (!text || typeof text !== 'string') return text
      // Remove all markdown formatting symbols
      return text
        .replace(/\*\*/g, '') // Remove ** (bold)
        .replace(/\*([^*]+)\*/g, '$1') // Remove *text* (italic) but keep the text
        .replace(/\*/g, '') // Remove any remaining single *
        .replace(/#{1,6}\s/g, '') // Remove markdown headers
        .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1') // Convert [text](url) to just text
        .replace(/__/g, '') // Remove __ (bold alternative)
        .replace(/_([^_]+)_/g, '$1') // Remove _text_ (italic) but keep the text
        .replace(/_/g, '') // Remove any remaining single _
        .replace(/`([^`]+)`/g, '$1') // Remove `code` but keep the text
        .replace(/```[\s\S]*?```/g, '') // Remove code blocks
        .trim()
    }

    // Clean all text fields in the course structure
    if (courseStructure.course) {
      if (courseStructure.course.description) {
        courseStructure.course.description = removeMarkdown(courseStructure.course.description)
      }
      if (courseStructure.course.overview) {
        courseStructure.course.overview = removeMarkdown(courseStructure.course.overview)
      }
      if (Array.isArray(courseStructure.course.learningObjectives)) {
        courseStructure.course.learningObjectives = courseStructure.course.learningObjectives.map(removeMarkdown)
      }
      if (Array.isArray(courseStructure.course.targetAudience)) {
        courseStructure.course.targetAudience = courseStructure.course.targetAudience.map(removeMarkdown)
      }
      if (Array.isArray(courseStructure.course.requirements)) {
        courseStructure.course.requirements = courseStructure.course.requirements.map(removeMarkdown)
      }
      if (Array.isArray(courseStructure.course.materialsIncluded)) {
        courseStructure.course.materialsIncluded = courseStructure.course.materialsIncluded.map(removeMarkdown)
      }
    }

    // Clean topics, lessons, and quiz content
    if (Array.isArray(courseStructure.topics)) {
      courseStructure.topics = courseStructure.topics.map((topic: any) => {
        if (topic.title) topic.title = removeMarkdown(topic.title)
        if (topic.summary) topic.summary = removeMarkdown(topic.summary)
        
        if (Array.isArray(topic.lessons)) {
          topic.lessons = topic.lessons.map((lesson: any) => {
            if (lesson.title) lesson.title = removeMarkdown(lesson.title)
            if (lesson.content) lesson.content = removeMarkdown(lesson.content)
            if (lesson.imageDescription) lesson.imageDescription = removeMarkdown(lesson.imageDescription)
            return lesson
          })
        }
        
        if (topic.quiz) {
          if (topic.quiz.title) topic.quiz.title = removeMarkdown(topic.quiz.title)
          if (topic.quiz.description) topic.quiz.description = removeMarkdown(topic.quiz.description)
          
          if (Array.isArray(topic.quiz.questions)) {
            topic.quiz.questions = topic.quiz.questions.map((question: any) => {
              if (question.question) question.question = removeMarkdown(question.question)
              if (question.explanation) question.explanation = removeMarkdown(question.explanation)
              if (Array.isArray(question.options)) {
                question.options = question.options.map(removeMarkdown)
              }
              if (question.correctAnswer && typeof question.correctAnswer === 'string') {
                question.correctAnswer = removeMarkdown(question.correctAnswer)
              }
              return question
            })
          }
        }
        
        return topic
      })
    }

    const statistics = courseStructureStats(courseStructure)
    
    // Validate that AI generated the requested structure
    console.log(`📊 AI Generated: ${statistics.totalTopics} topics (requested ${numberOfTopics}), ${statistics.totalLessons} lessons (requested ${totalLessons})`)
    
    if (isCourseStructureIncomplete(statistics, numberOfTopics, totalLessons)) {
      console.warn(`⚠️ Single-call generation incomplete (${statistics.totalTopics}/${numberOfTopics} topics). Retrying with multi-call...`)
      return await generateCourseInBatches({
        courseData,
        content,
        numberOfTopics,
        lessonsPerTopic,
        totalLessons,
        totalQuizzes,
        openai,
        contentText,
        mappedDifficulty
      })
    }

    return {
      success: true,
      courseStructure: courseStructure,
      statistics: statistics
    }

  } catch (error: any) {
    console.error('Enhanced course generation error:', error)
    const detail = error?.message || error?.toString?.() || 'Unknown error'
    return {
      success: false,
      message: `Failed to generate enhanced course structure: ${detail}`,
      error: detail
    }
  }
}

// Generate large courses in multiple API calls with linear progression
async function generateCourseInBatches(params: {
  courseData: any
  content: any
  numberOfTopics: number
  lessonsPerTopic: number
  totalLessons: number
  totalQuizzes: number
  openai: OpenAI
  contentText: string
  mappedDifficulty: string
}) {
  const {
    courseData,
    content,
    numberOfTopics,
    lessonsPerTopic,
    totalLessons,
    totalQuizzes,
    openai,
    contentText,
    mappedDifficulty
  } = params

  try {
    console.log('🔄 Starting multi-call course generation...')
    
    // Step 1: Generate course metadata and topic outline (foundation)
    console.log('📋 Step 1/3: Generating course metadata and topic outline...')
    const metadataResult = await generateCourseMetadata({
      courseData,
      contentText,
      mappedDifficulty,
      numberOfTopics,
      lessonsPerTopic,
      openai
    })

    if (!metadataResult.success) {
      return metadataResult
    }

    const { courseMetadata, topicOutline } = metadataResult

    // Step 2: Generate topics in batches (with linear progression context)
    console.log(`📚 Step 2/3: Generating ${numberOfTopics} topics in batches...`)
    const topicsPerBatch = getTopicsPerBatch(lessonsPerTopic)
    const batches: number[][] = []
    
    for (let i = 0; i < numberOfTopics; i += topicsPerBatch) {
      batches.push(
        Array.from({ length: Math.min(topicsPerBatch, numberOfTopics - i) }, (_, j) => i + j + 1)
      )
    }

    console.log(`📦 Splitting into ${batches.length} batches: ${batches.map(b => `Topics ${b[0]}-${b[b.length-1]}`).join(', ')}`)

    const allTopics: any[] = []
    
    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batch = batches[batchIndex]
      const topicNumbers = batch
      const isFirstBatch = batchIndex === 0
      const isLastBatch = batchIndex === batches.length - 1
      
      console.log(`\n🔄 Generating batch ${batchIndex + 1}/${batches.length} (Topics ${topicNumbers[0]}-${topicNumbers[topicNumbers.length - 1]})...`)
      
      // Provide context about previous topics for linear progression
      const previousTopicsContext = allTopics.length > 0
        ? `\n\nPREVIOUSLY GENERATED TOPICS (for reference and linear progression):\n${allTopics.map((t, idx) => 
            `Topic ${idx + 1}: ${t.title}\nSummary: ${t.summary}\nLessons: ${t.lessons.map((l: any) => l.title).join(', ')}`
          ).join('\n\n')}\n\nIMPORTANT: The topics you generate should build upon and progress logically from the topics above.`
        : ''

      const batchResult = await generateTopicBatch({
        courseData,
        contentText,
        mappedDifficulty,
        topicNumbers,
        topicOutline,
        lessonsPerTopic,
        openai,
        previousTopicsContext,
        isFirstBatch,
        isLastBatch,
        totalTopics: numberOfTopics
      })

      if (!batchResult.success) {
        if (topicNumbers.length > 1) {
          console.warn(`⚠️ Batch ${batchIndex + 1} failed (${batchResult.message}). Retrying topics one at a time...`)
          for (const topicNum of topicNumbers) {
            const previousTopicsContextForOne = allTopics.length > 0
              ? `\n\nPREVIOUSLY GENERATED TOPICS (for reference and linear progression):\n${allTopics.map((t, idx) =>
                  `Topic ${idx + 1}: ${t.title}\nSummary: ${t.summary}\nLessons: ${t.lessons.map((l: any) => l.title).join(', ')}`
                ).join('\n\n')}\n\nIMPORTANT: The topics you generate should build upon and progress logically from the topics above.`
              : ''

            const singleResult = await generateTopicBatch({
              courseData,
              contentText,
              mappedDifficulty,
              topicNumbers: [topicNum],
              topicOutline,
              lessonsPerTopic,
              openai,
              previousTopicsContext: previousTopicsContextForOne,
              isFirstBatch: allTopics.length === 0,
              isLastBatch: topicNum === numberOfTopics,
              totalTopics: numberOfTopics
            })

            if (!singleResult.success) {
              return singleResult
            }

            allTopics.push(...singleResult.topics)
            console.log(`✅ Topic ${topicNum} complete`)
          }
          continue
        }
        return batchResult
      }

      allTopics.push(...batchResult.topics)
      console.log(`✅ Batch ${batchIndex + 1} complete: Generated ${batchResult.topics.length} topics`)
    }

    // Step 3: Assemble complete course structure
    console.log('\n🔗 Step 3/3: Assembling complete course structure...')
    
    const completeCourseStructure = {
      course: {
        ...courseMetadata,
        totalTopics: numberOfTopics,
        totalLessons: totalLessons,
        lessonsPerTopic: lessonsPerTopic,
        totalQuizzes: totalQuizzes
      },
      topics: allTopics
    }

    const statistics = courseStructureStats(completeCourseStructure)

    console.log(`✅ Multi-call generation complete: ${statistics.totalTopics} topics, ${statistics.totalLessons} lessons, ${statistics.totalQuizzes} quizzes`)

    if (isCourseStructureIncomplete(statistics, numberOfTopics, totalLessons)) {
      return {
        success: false,
        message: `Course generation incomplete: got ${statistics.totalTopics}/${numberOfTopics} topics and ${statistics.totalLessons}/${totalLessons} lessons. Try fewer topics or lessons per topic.`,
        statistics,
      }
    }

    return {
      success: true,
      courseStructure: completeCourseStructure,
      statistics: statistics
    }

  } catch (error: any) {
    console.error('Multi-call course generation error:', error)
    return {
      success: false,
      message: 'Failed to generate course in batches',
      error: error.message || error.toString()
    }
  }
}

// Generate course metadata and topic outline (foundation for linear progression)
async function generateCourseMetadata(params: {
  courseData: any
  contentText: string
  mappedDifficulty: string
  numberOfTopics: number
  lessonsPerTopic: number
  openai: OpenAI
}) {
  const { courseData, contentText, mappedDifficulty, numberOfTopics, lessonsPerTopic, openai } = params

  const systemPrompt = `You are an expert course designer. Generate ONLY the course metadata and a logical topic outline that ensures linear progression and learning flow.

Create a comprehensive course structure with:
1. Detailed course overview
2. Learning objectives (5-7)
3. Target audience (4-5 types)
4. Course requirements
5. Course materials
6. 10 keyword tags
7. A logical topic outline with ${numberOfTopics} topics that build upon each other progressively

The topic outline should show:
- Topic titles in logical learning order
- Brief summaries showing how each topic builds on previous ones
- Learning progression from foundational concepts to advanced applications`

  const userMessage = `Course: "${courseData.title}"
Description: "${courseData.description}"
Difficulty: ${mappedDifficulty}

Training Materials:
${contentText.substring(0, 5000)}...

Generate course metadata and a ${numberOfTopics}-topic outline with logical progression. Return JSON:
{
  "course": {
    "title": "${courseData.title}",
    "description": "${courseData.description}",
    "difficulty": "${mappedDifficulty}",
    "overview": "...",
    "learningObjectives": ["..."],
    "targetAudience": ["..."],
    "requirements": ["..."],
    "materialsIncluded": ["..."],
    "tags": ["...", ...10 tags]
  },
  "topicOutline": [
    {
      "number": 1,
      "title": "Topic 1 Title",
      "summary": "Brief summary showing foundational concepts",
      "learningFocus": "What students will learn in this topic"
    },
    ...${numberOfTopics} topics total, each building on previous
  ]
}`

  try {
    const completion = await openai.chat.completions.create({
      model: COURSE_MODEL,
      reasoning_effort: 'none',
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage }
      ],
      max_completion_tokens: 4096, // Metadata is smaller
      response_format: { type: "json_object" }
    })

    const result = extractJsonObject(completion.choices[0]?.message?.content || '')
    
    return {
      success: true,
      courseMetadata: result.course,
      topicOutline: result.topicOutline || []
    }
  } catch (error: any) {
    return {
      success: false,
      message: 'Failed to generate course metadata',
      error: error.message
    }
  }
}

// Generate a batch of topics with lessons and quizzes
async function generateTopicBatch(params: {
  courseData: any
  contentText: string
  mappedDifficulty: string
  topicNumbers: number[]
  topicOutline: any[]
  lessonsPerTopic: number
  openai: OpenAI
  previousTopicsContext: string
  isFirstBatch: boolean
  isLastBatch: boolean
  totalTopics: number
}) {
  const {
    courseData,
    contentText,
    mappedDifficulty,
    topicNumbers,
    topicOutline,
    lessonsPerTopic,
    openai,
    previousTopicsContext,
    isFirstBatch,
    isLastBatch,
    totalTopics
  } = params

  // Get topic outlines for this batch
  const batchOutlines = topicOutline.filter((t: any) => topicNumbers.includes(t.number))

  const systemPrompt = `You are an expert course designer. Generate topics with lessons and quizzes that follow logical linear progression.

CRITICAL: Maintain linear progression:
- Each topic should build upon previous topics
- Lessons within a topic should progress from basic to advanced
- Ensure continuity and logical flow throughout
- Reference concepts from earlier topics when appropriate

CRITICAL: DO NOT use ANY markdown formatting symbols like asterisks, underscores, hash symbols, or code formatting - write ONLY plain text without any formatting symbols
- All text must be plain text only - no bold, italic, headers, code blocks, or any other markdown formatting`

  const userMessage = `Course: "${courseData.title}"
Description: "${courseData.description}"
Difficulty: ${mappedDifficulty}

${previousTopicsContext}

TOPIC OUTLINE FOR THIS BATCH:
${batchOutlines.map((t: any) => 
  `Topic ${t.number}: ${t.title}\nSummary: ${t.summary}\nLearning Focus: ${t.learningFocus}`
).join('\n\n')}

Training Materials:
${contentText.substring(0, 8000)}...

Generate EXACTLY ${topicNumbers.length} topics (Topics ${topicNumbers[0]}-${topicNumbers[topicNumbers.length - 1]}) with:
- ${lessonsPerTopic} lessons per topic (400-600 words each)
- 1 quiz per topic (20 questions: 8 single_choice, 5 true_false, 4 multiple_choice, 3 open_ended)

Return JSON:
{
  "topics": [
    {
      "id": "topic-${topicNumbers[0]}",
      "title": "Topic Title",
      "summary": "Topic summary",
      "order": ${topicNumbers[0]},
      "lessons": [
        {
          "id": "lesson-${topicNumbers[0]}-1",
          "title": "Lesson Title",
          "content": "400-600 words...",
          "order": 1,
          "imageDescription": "..."
        }
      ],
      "quiz": {
        "id": "quiz-${topicNumbers[0]}",
        "title": "Quiz Title",
        "description": "...",
        "questions": [...20 questions]
      }
    }
  ]
}`

  try {
    const batchOutputEstimate = estimateCourseOutputTokens(topicNumbers.length, lessonsPerTopic)
    const maxTokens = Math.min(Math.max(batchOutputEstimate * 1.2, 16384), MAX_COMPLETION_TOKENS)

    const completion = await openai.chat.completions.create({
      model: COURSE_MODEL,
      reasoning_effort: 'none',
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage }
      ],
      max_completion_tokens: maxTokens,
      response_format: { type: "json_object" }
    })

    const finishReason = completion.choices[0]?.finish_reason
    const reply = completion.choices[0]?.message?.content || ''

    if (finishReason === 'length') {
      if (topicNumbers.length > 1) {
        return {
          success: false,
          message: `Topic batch ${topicNumbers[0]}-${topicNumbers[topicNumbers.length - 1]} was truncated.`,
        }
      }
      return {
        success: false,
        message: `Topic ${topicNumbers[0]} was truncated. Try fewer lessons per topic.`,
      }
    }

    let result: any
    try {
      result = extractJsonObject(reply)
    } catch (parseError: any) {
      if (topicNumbers.length > 1) {
        return {
          success: false,
          message: `Topic batch ${topicNumbers[0]}-${topicNumbers[topicNumbers.length - 1]} returned invalid JSON.`,
          error: parseError?.message || String(parseError),
        }
      }
      return {
        success: false,
        message: `Topic ${topicNumbers[0]} returned invalid JSON.`,
        error: parseError?.message || String(parseError),
      }
    }

    const topics = result.topics || []

    if (topics.length < topicNumbers.length) {
      if (topicNumbers.length > 1) {
        return {
          success: false,
          message: `Topic batch ${topicNumbers[0]}-${topicNumbers[topicNumbers.length - 1]} returned ${topics.length}/${topicNumbers.length} topics.`,
        }
      }
      return {
        success: false,
        message: `Topic ${topicNumbers[0]} was incomplete (${topics.length} topic returned).`,
      }
    }
    
    return {
      success: true,
      topics
    }
  } catch (error: any) {
    return {
      success: false,
      message: 'Failed to generate topic batch',
      error: error.message
    }
  }
}

/** Phase A: Pinecone + course metadata/outline (lightweight, for client-orchestrated generation) */
export async function prepareCourseOutline(params: { courseData: any }) {
  try {
    const { courseData } = params
    const numberOfTopics = courseData.numberOfTopics || 6
    const lessonsPerTopic = courseData.lessonsPerTopic || 4

    const contentResult = await queryPineconeContent({
      title: courseData.title,
      description: courseData.description,
      duration: 3,
      difficulty: courseData.difficulty,
    })

    if (!contentResult.success) {
      return {
        success: false,
        message: contentResult.message || 'Failed to query course content',
        error: contentResult.error,
      }
    }

    const content = contentResult.content
    const contentText =
      content.allContent && content.allContent.length > 0
        ? content.allContent.map((c: CourseContent) => `From ${c.fileName}: ${c.text}`).join('\n\n---\n\n')
        : 'No specific training materials found. Generate comprehensive content based on industry best practices and OSHA standards.'

    const difficultyMap: { [key: string]: string } = {
      beginner: 'beginner',
      intermediate: 'intermediate',
      expert: 'expert',
    }
    const mappedDifficulty = difficultyMap[courseData.difficulty] || 'beginner'

    const openaiApiKey = process.env.OPENAI_API_KEY
    if (!openaiApiKey) {
      return { success: false, message: 'Missing OpenAI API key' }
    }
    const openai = new OpenAI({ apiKey: openaiApiKey })

    const metadataResult = await generateCourseMetadata({
      courseData,
      contentText,
      mappedDifficulty,
      numberOfTopics,
      lessonsPerTopic,
      openai,
    })

    if (!metadataResult.success) {
      return metadataResult
    }

    // Cap knowledge-base text so it can be passed between serverless calls safely
    const contentSnippet = contentText.substring(0, 12000)

    return {
      success: true,
      courseMetadata: metadataResult.courseMetadata,
      topicOutline: metadataResult.topicOutline || [],
      contentSnippet,
      mappedDifficulty,
      numberOfTopics,
      lessonsPerTopic,
      documentsFound: content.total,
    }
  } catch (error: any) {
    return {
      success: false,
      message: 'Failed to prepare course outline',
      error: error?.message || String(error),
    }
  }
}

/** Phase B: Generate a single topic (own serverless timeout budget) */
export async function generateOneCourseTopic(params: {
  courseData: any
  contentSnippet: string
  mappedDifficulty: string
  topicNumber: number
  topicOutline: any[]
  previousTopics: any[]
  lessonsPerTopic: number
  totalTopics: number
}) {
  try {
    const {
      courseData,
      contentSnippet,
      mappedDifficulty,
      topicNumber,
      topicOutline,
      previousTopics,
      lessonsPerTopic,
      totalTopics,
    } = params

    const openaiApiKey = process.env.OPENAI_API_KEY
    if (!openaiApiKey) {
      return { success: false, message: 'Missing OpenAI API key' }
    }
    const openai = new OpenAI({ apiKey: openaiApiKey })

    const previousTopicsContext =
      previousTopics.length > 0
        ? `\n\nPREVIOUSLY GENERATED TOPICS (for reference and linear progression):\n${previousTopics
            .map(
              (t, idx) =>
                `Topic ${idx + 1}: ${t.title}\nSummary: ${t.summary}\nLessons: ${(t.lessons || []).map((l: any) => l.title).join(', ')}`
            )
            .join('\n\n')}\n\nIMPORTANT: The topics you generate should build upon and progress logically from the topics above.`
        : ''

    const batchResult = await generateTopicBatch({
      courseData,
      contentText: contentSnippet || '',
      mappedDifficulty,
      topicNumbers: [topicNumber],
      topicOutline,
      lessonsPerTopic,
      openai,
      previousTopicsContext,
      isFirstBatch: previousTopics.length === 0,
      isLastBatch: topicNumber === totalTopics,
      totalTopics,
    })

    if (!batchResult.success) {
      return batchResult
    }

    const topic = batchResult.topics?.[0]
    if (!topic) {
      return {
        success: false,
        message: `No topic returned for topic ${topicNumber}`,
      }
    }

    return {
      success: true,
      topic,
    }
  } catch (error: any) {
    return {
      success: false,
      message: `Failed to generate topic ${params.topicNumber}`,
      error: error?.message || String(error),
    }
  }
}

export async function createCourseInTutorLMS(
  courseStructure: any, 
  shouldGenerateImages: boolean = false,
  shouldSearchImages: boolean = false,
  onProgress?: (message: string, topicIndex?: number) => void | Promise<void>,
  skipImages: boolean = false
) {
  const report = async (message: string, topicIndex?: number) => {
    logDebug(message)
    if (onProgress) {
      try {
        await onProgress(message, topicIndex)
      } catch {
        // Progress updates must not fail course creation
      }
    }
  }

  try {
    await report('📚 Connecting to Tutor LMS...')
    logDebug('Creating course in Tutor LMS', { 
      title: courseStructure.course.title,
      shouldGenerateImages: shouldGenerateImages,
      shouldSearchImages: shouldSearchImages
    })

    const config = {
      baseUrl: process.env.TUTOR_BASE_URL || '',
      consumerKey: process.env.TUTOR_API_KEY || '',
      consumerSecret: process.env.TUTOR_API_SECRET || ''
    }

    if (!config.baseUrl || !config.consumerKey || !config.consumerSecret) {
      throw new Error('Missing Tutor LMS configuration')
    }

    // Step 1: Create the basic course with ALL Additional section fields
    const courseData = {
      post_title: courseStructure.course.title,
      post_content: courseStructure.course.description,
      post_status: 'draft',
      post_author: 1,
      course_level: courseStructure.course.difficulty,
      // Course duration as object (hours and minutes)
      course_duration: {
        hours: Math.floor(courseStructure.course.duration || 3),
        minutes: 0
      },
      // Additional section fields
      course_overview: courseStructure.course.overview || courseStructure.course.description,
      course_benefits: courseStructure.course.learningObjectives?.join('\n') || '',
      course_target_audience: courseStructure.course.targetAudience?.join('\n') || '',
      course_requirements: courseStructure.course.requirements?.join('\n') || '',
      course_material_includes: courseStructure.course.materialsIncluded?.join('\n') || ''
    }
    
    logDebug('📤 Creating course with complete Additional section:', courseData)
    await report('📚 Creating course shell in Tutor LMS...')

    const courseResponse = await fetch(`${config.baseUrl}wp-json/tutor/v1/courses`, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(courseData),
      signal: AbortSignal.timeout(60_000),
    })

    if (!courseResponse.ok) {
      const errorText = await courseResponse.text()
      throw new Error(`Failed to create course: ${courseResponse.status} - ${errorText}`)
    }

    const courseResult = await courseResponse.json()
    const courseId = courseResult.data || courseResult.id
    logDebug('✅ Created course with ID:', courseId)
    await report(`✅ Course shell created (ID: ${courseId})`)

    // Create full Tutor LMS structure FIRST (topics/lessons/quizzes).
    // Images run afterward so a Vercel timeout still leaves a usable course.
    const createdLessons: Array<{ lessonId: string | number; lesson: any }> = []

    // Step 2: Create topics, lessons, and quizzes
    for (let topicIndex = 0; topicIndex < courseStructure.topics.length; topicIndex++) {
      const topic = courseStructure.topics[topicIndex]
      await report(
        `📚 Creating topic ${topicIndex + 1}/${courseStructure.topics.length}: ${topic.title}`,
        topicIndex
      )

      // Create topic with correct API parameters
      const topicPayload = {
        topic_title: topic.title,
        topic_summary: topic.summary,
        topic_course_id: courseId,
        topic_author: 1
      }

      logDebug('📤 Creating topic with payload:', topicPayload)
      
      const topicResponse = await fetch(`${config.baseUrl}wp-json/tutor/v1/topics`, {
        method: 'POST',
        headers: {
          'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(topicPayload),
        signal: AbortSignal.timeout(60_000),
      })

      if (!topicResponse.ok) {
        const errorText = await topicResponse.text()
        logDebug(`❌ Failed to create topic:`, {
          status: topicResponse.status,
          statusText: topicResponse.statusText,
          error: errorText
        })
        continue
      }

      const topicResult = await topicResponse.json()
      logDebug('📥 Topic response:', topicResult)
      
      const topicId = topicResult.data?.id || topicResult.data || topicResult.id
      
      if (!topicId) {
        logDebug(`❌ Could not extract topic ID from response`)
        continue
      }
      
      logDebug('✅ Created topic with ID:', topicId)

      // Create lessons for this topic
      for (const lesson of topic.lessons) {
        const lessonPayload = {
          topic_id: topicId,
          lesson_title: lesson.title,
          lesson_content: lesson.content,
          lesson_author: 1
        }

        logDebug('📤 Creating lesson with payload:', lessonPayload)

        const lessonResponse = await fetch(`${config.baseUrl}wp-json/tutor/v1/lessons/`, {
          method: 'POST',
          headers: {
            'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(lessonPayload),
          signal: AbortSignal.timeout(60_000),
        })

        if (!lessonResponse.ok) {
          const errorText = await lessonResponse.text()
          logDebug(`❌ Failed to create lesson:`, {
            status: lessonResponse.status,
            statusText: lessonResponse.statusText,
            error: errorText
          })
          continue
        }

        const lessonResult = await lessonResponse.json()
        logDebug('📥 Lesson response:', lessonResult)
        
        const lessonId = lessonResult.data?.id || lessonResult.data || lessonResult.id
        
        if (!lessonId) {
          logDebug(`❌ Could not extract lesson ID from response`)
          continue
        }
        
        logDebug('✅ Created lesson with ID:', lessonId)
        createdLessons.push({ lessonId, lesson })
      }

      // Create quiz for this topic
      if (topic.quiz) {
        const quizPayload = {
          topic_id: topicId,
          quiz_title: topic.quiz.title,
          quiz_author: 1,
          quiz_description: topic.quiz.description || '',
          quiz_options: {
            time_limit: { time_value: 45, time_type: 'minutes' }, // Increased for 20 questions
            feedback_mode: 'default',
            question_layout_view: 'question_below_each_other',
            attempts_allowed: 3,
            passing_grade: 70,
            max_questions_for_answer: topic.quiz.questions.length, // Should be 20
            questions_order: 'rand',
            short_answer_characters_limit: 500,
            open_ended_answer_characters_limit: 1000
          }
        }

        logDebug('📤 Creating quiz with payload:', quizPayload)

        const quizResponse = await fetch(`${config.baseUrl}wp-json/tutor/v1/quizzes`, {
          method: 'POST',
          headers: {
            'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(quizPayload),
          signal: AbortSignal.timeout(60_000),
        })

        if (!quizResponse.ok) {
          const errorText = await quizResponse.text()
          logDebug(`❌ Failed to create quiz:`, {
            status: quizResponse.status,
            statusText: quizResponse.statusText,
            error: errorText
          })
          continue
        }

        const quizResult = await quizResponse.json()
        logDebug('📥 Quiz response:', quizResult)
        
        const quizId = quizResult.data?.id || quizResult.data || quizResult.id
        
        if (!quizId) {
          logDebug(`❌ Could not extract quiz ID from response`)
          continue
        }
        
        logDebug('✅ Created quiz with ID:', quizId)

        const authHeader = `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`
        const questions = topic.quiz.questions || []

        await runInParallel(questions, 5, async (question) => {
          const mappedType = question.type || 'single_choice'

          let questionData: any = {
            quiz_id: quizId,
            question_title: question.question,
            question_type: mappedType,
            answer_required: 1,
            randomize_question: 1,
            question_mark: 1.00,
            show_question_mark: 1,
            answer_explanation: question.explanation || '',
            question_description: question.explanation || ''
          }

          if (mappedType === 'single_choice') {
            questionData.options = question.options || []
            questionData.correct_answer = question.options?.[question.correctAnswer] || question.options?.[0]
          } else if (mappedType === 'multiple_choice') {
            questionData.options = question.options || []
            questionData.correct_answer = question.correctAnswers?.map((idx: number) => question.options?.[idx]) || []
          } else if (mappedType === 'true_false') {
            questionData.correct_answer = question.correctAnswer === 0 ? 'true' : 'false'
          } else if (mappedType === 'open_ended') {
            questionData.question_type = 'open_ended'
          } else if (mappedType === 'short_answer') {
            questionData.question_type = 'short_answer'
          }

          logDebug('📤 Creating question:', questionData)

          const questionResponse = await fetch(`${config.baseUrl}wp-json/tutor/v1/quiz-questions`, {
            method: 'POST',
            headers: {
              'Authorization': authHeader,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(questionData),
            signal: AbortSignal.timeout(60_000),
          })

          if (questionResponse.ok) {
            const questionResult = await questionResponse.json()
            logDebug('✅ Created question:', questionResult)
          } else {
            const errorText = await questionResponse.text()
            logDebug('❌ Failed to create question:', errorText)
          }
        })
      }
    }

    await report('✅ Tutor LMS structure complete (topics, lessons, quizzes)')

    if (!skipImages) {
      await runCourseImagePhase({
        courseStructure,
        courseId,
        createdLessons,
        shouldGenerateImages,
        shouldSearchImages,
        config,
        report,
      })
    }

    return {
      success: true,
      courseId: courseId,
      permalink: `${config.baseUrl}course/${courseStructure.course.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}/`,
      statistics: {
        totalTopics: courseStructure.topics.length,
        totalLessons: courseStructure.topics.reduce((sum: number, topic: any) => sum + topic.lessons.length, 0),
        totalQuizzes: courseStructure.topics.filter((topic: any) => topic.quiz).length
      },
      createdLessons,
      config,
    }

  } catch (error: any) {
    logDebug('❌ Tutor LMS Error:', error.message)
    return {
      success: false,
      message: 'Failed to create course in Tutor LMS',
      error: error.message
    }
  }
}

export async function runCourseImagePhase(params: {
  courseStructure: any
  courseId: string | number
  createdLessons: Array<{ lessonId: string | number; lesson: any }>
  shouldGenerateImages: boolean
  shouldSearchImages: boolean
  config: { baseUrl: string; consumerKey: string; consumerSecret: string }
  report?: (message: string) => void | Promise<void>
}) {
  const {
    courseStructure,
    courseId,
    createdLessons,
    shouldGenerateImages,
    shouldSearchImages,
    config,
  } = params
  const report = async (message: string) => {
    logDebug(message)
    if (params.report) {
      try {
        await params.report(message)
      } catch {
        // ignore
      }
    }
  }

  logDebug('🔍 Image options check:', { shouldGenerateImages, shouldSearchImages })
  try {
    if (shouldGenerateImages === true) {
        await report('🎨 Generating course featured image...')
        const courseImage = await generateFeaturedImage({
          title: courseStructure.course.title,
          description: courseStructure.course.description,
          type: 'course'
        })

        if (!courseImage.success) {
          await report(`⚠️ Course image generation failed: ${courseImage.error || 'unknown error'}`)
        } else if (courseImage.imageUrl) {
          await report('📤 Uploading course featured image to WordPress...')
          const uploadResult = await uploadImageToWordPress({
            imageUrl: courseImage.imageUrl,
            title: `${courseStructure.course.title} - Featured Image`,
            config: config
          })

          if (uploadResult.success && uploadResult.mediaId) {
            const featuredResponse = await fetch(`${config.baseUrl}wp-json/tutor/v1/courses/${courseId}`, {
              method: 'POST',
              headers: {
                'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ thumbnail_id: uploadResult.mediaId }),
              signal: AbortSignal.timeout(60_000),
            })
            if (featuredResponse.ok) {
              await report('✅ Course featured image set')
            }
          }
        }

        for (let i = 0; i < createdLessons.length; i++) {
          const { lessonId, lesson } = createdLessons[i]
          await report(`🎨 Generating image for lesson ${i + 1}/${createdLessons.length}: ${lesson.title}`)
          const lessonImage = await generateFeaturedImage({
            title: lesson.title,
            description: lesson.imageDescription || lesson.title,
            type: 'lesson',
            lessonContent: lesson.content
          })

          if (!lessonImage.success || !lessonImage.imageUrl) {
            logDebug(`⚠️ Lesson image generation failed for "${lesson.title}":`, lessonImage.error)
            continue
          }

          const uploadResult = await uploadImageToWordPress({
            imageUrl: lessonImage.imageUrl,
            title: `${lesson.title} - Lesson Image`,
            config: config
          })

          if (!uploadResult.success || !uploadResult.mediaId) continue

          await fetch(`${config.baseUrl}wp-json/tutor/v1/lessons/${lessonId}`, {
            method: 'POST',
            headers: {
              'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ thumbnail_id: uploadResult.mediaId }),
            signal: AbortSignal.timeout(60_000),
          })
        }
      } else if (shouldSearchImages === true) {
        await report('🔍 Searching WordPress media library for course image...')
        const searchResult = await searchWordPressMedia({
          searchText: `${courseStructure.course.title} ${courseStructure.course.description}`,
          config: config
        })
        if (searchResult.success && searchResult.mediaId) {
          await fetch(`${config.baseUrl}wp-json/tutor/v1/courses/${courseId}`, {
            method: 'POST',
            headers: {
              'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ thumbnail_id: searchResult.mediaId }),
            signal: AbortSignal.timeout(60_000),
          })
        }

        for (const { lessonId, lesson } of createdLessons) {
          const lessonSearchResult = await searchWordPressMedia({
            searchText: `${lesson.title} ${lesson.content?.substring(0, 200) || ''}`,
            config: config
          })
          if (lessonSearchResult.success && lessonSearchResult.mediaId) {
            await fetch(`${config.baseUrl}wp-json/tutor/v1/lessons/${lessonId}`, {
              method: 'POST',
              headers: {
                'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ thumbnail_id: lessonSearchResult.mediaId }),
              signal: AbortSignal.timeout(60_000),
            })
          }
        }
      } else {
        await report('⏭️ Skipping AI images (disabled)')
      }
  } catch (imageError: any) {
    logDebug('⚠️ Image phase interrupted:', imageError?.message || imageError)
    await report(`⚠️ Image phase interrupted: ${imageError?.message || 'unknown error'}. Course structure was still created.`)
  }
}

// Search WordPress media library for relevant images using keyword matching
export async function searchWordPressMedia(params: {
  searchText: string
  config: any
}) {
  try {
    logDebug('🔍 Searching WordPress media library:', { searchText: params.searchText.substring(0, 100) })
    
    const baseUrl = params.config.baseUrl.endsWith('/') ? params.config.baseUrl : `${params.config.baseUrl}/`
    const wpUsername = process.env.WORDPRESS_USERNAME || ''
    const wpAppPassword = process.env.WORDPRESS_APP_PASSWORD || ''
    
    if (!wpUsername || !wpAppPassword) {
      logDebug('⚠️ WordPress credentials not configured for media search')
      return {
        success: false,
        error: 'WordPress credentials not configured'
      }
    }
    
    // Fetch media from WordPress (fetch up to 300 images as mentioned)
    // WordPress API allows max 100 per page, so we'll fetch multiple pages if needed
    let allMediaItems: any[] = []
    let page = 1
    const perPage = 100
    const maxPages = 3 // To get up to 300 images
    
    while (page <= maxPages) {
      const mediaUrl = `${baseUrl}wp-json/wp/v2/media?per_page=${perPage}&page=${page}&orderby=date&order=desc`
      
      const pageResponse = await fetch(mediaUrl, {
        method: 'GET',
        headers: {
          'Authorization': `Basic ${Buffer.from(`${wpUsername}:${wpAppPassword}`).toString('base64')}`,
          'Content-Type': 'application/json'
        }
      })
      
      if (!pageResponse.ok) {
        if (page === 1) {
          // Only log error on first page
          const errorText = await pageResponse.text()
          logDebug('❌ Failed to fetch WordPress media:', { status: pageResponse.status, error: errorText })
          return {
            success: false,
            error: `Failed to fetch media: ${pageResponse.status}`
          }
        }
        break // No more pages
      }
      
      const pageMediaItems: any[] = await pageResponse.json()
      
      if (pageMediaItems.length === 0) {
        break // No more items
      }
      
      allMediaItems = allMediaItems.concat(pageMediaItems)
      
      // If we got fewer items than per_page, we've reached the end
      if (pageMediaItems.length < perPage) {
        break
      }
      
      page++
    }
    
    const mediaItems = allMediaItems
    logDebug(`📊 Fetched ${mediaItems.length} media items from WordPress`)
    
    if (mediaItems.length === 0) {
      return {
        success: false,
        error: 'No media items found in WordPress library'
      }
    }
    
    // Extract keywords from search text (lowercase for matching)
    const searchKeywords = params.searchText
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(word => word.length > 3) // Filter out short words
      .slice(0, 10) // Limit to top 10 keywords
    
    logDebug('🔑 Search keywords:', searchKeywords)
    
    // Score each media item based on keyword matching
    const scoredMedia = mediaItems.map((media: any) => {
      const title = (media.title?.rendered || media.title || '').toLowerCase()
      const description = (media.description?.rendered || media.description || '').toLowerCase()
      const caption = (media.caption?.rendered || media.caption || '').toLowerCase()
      const altText = (media.alt_text || '').toLowerCase()
      const filename = (media.source_url || '').toLowerCase()
      
      // Combine all text fields
      const allText = `${title} ${description} ${caption} ${altText} ${filename}`
      
      // Calculate match score
      let score = 0
      for (const keyword of searchKeywords) {
        // Exact matches get higher scores
        if (title.includes(keyword)) score += 5
        if (altText.includes(keyword)) score += 4
        if (description.includes(keyword)) score += 3
        if (caption.includes(keyword)) score += 2
        if (filename.includes(keyword)) score += 1
        if (allText.includes(keyword)) score += 1
      }
      
      return {
        media,
        score,
        mediaId: media.id
      }
    })
    
    // Sort by score (highest first) and get the best match
    scoredMedia.sort((a, b) => b.score - a.score)
    const bestMatch = scoredMedia[0]
    
    logDebug('🏆 Best media match:', {
      mediaId: bestMatch.mediaId,
      score: bestMatch.score,
      title: bestMatch.media.title?.rendered || bestMatch.media.title
    })
    
    // Only return if score is above threshold (at least 1 keyword match)
    if (bestMatch.score > 0) {
      return {
        success: true,
        mediaId: bestMatch.mediaId,
        score: bestMatch.score,
        url: bestMatch.media.source_url
      }
    } else {
      logDebug('⚠️ No media items matched the search criteria')
      return {
        success: false,
        error: 'No matching images found'
      }
    }
    
  } catch (error: any) {
    logDebug('❌ Error searching WordPress media:', error.message)
    return {
      success: false,
      error: error.message
    }
  }
}

// Generate professional featured image using GPT Image 2
export async function generateFeaturedImage(params: {
  title: string
  description: string
  type: 'course' | 'lesson'
  lessonContent?: string
}) {
  try {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
    
    // Create a professional prompt for safety training imagery
    let imagePrompt = ''
    
    if (params.type === 'course') {
      imagePrompt = `Create a professional, eye-catching featured image for a workplace safety training course titled "${params.title}". The image should be: modern, professional, relevant to workplace safety and HAZWOPER training, visually appealing, suitable for educational content. Include elements like safety equipment, workers in protective gear, or safety symbols. Style: Clean, professional, corporate training aesthetic. No text or words in the image.`
    } else {
      imagePrompt = `Create a professional educational image for a safety training lesson titled "${params.title}". The lesson covers: ${params.lessonContent?.substring(0, 300)}. The image should be: professional, relevant to the specific lesson topic, educational, clear and focused. Include specific safety equipment, procedures, or scenarios mentioned in the lesson. Style: Clean, professional, corporate training aesthetic. No text or words in the image.`
    }
    
    logDebug(`🎨 Generating ${params.type} image:`, { title: params.title })
    
    const imageResponse = await openai.images.generate({
      model: "gpt-image-2-2026-04-21",
      prompt: imagePrompt,
      n: 1,
      size: "1536x1024",
      quality: "high",
    })
    
    const imageBase64 = imageResponse.data?.[0]?.b64_json
    
    if (!imageBase64) {
      throw new Error('No image data returned from gpt-image-2')
    }
    
    // Data URL so WordPress upload can decode without a remote fetch
    const imageUrl = `data:image/png;base64,${imageBase64}`
    
    logDebug(`✅ Generated ${params.type} image (base64, ${imageBase64.length} chars)`)
    
    return {
      success: true,
      imageUrl: imageUrl
    }
    
  } catch (error: any) {
    logDebug(`❌ Image generation error for ${params.type}:`, error.message)
    return {
      success: false,
      error: error.message
    }
  }
}

// Upload image to WordPress media library
export async function uploadImageToWordPress(params: {
  imageUrl: string
  title: string
  config: any
}) {
  try {
    logDebug('📤 Uploading image to WordPress:', params.title)
    
    let imageBuffer: Buffer
    if (params.imageUrl.startsWith('data:')) {
      const base64 = params.imageUrl.split(',')[1]
      if (!base64) {
        throw new Error('Invalid data URL for image upload')
      }
      imageBuffer = Buffer.from(base64, 'base64')
    } else {
      // Download the image from a remote URL
      const imageResponse = await fetch(params.imageUrl)
      if (!imageResponse.ok) {
        throw new Error(`Failed to download image: ${imageResponse.status}`)
      }
      imageBuffer = Buffer.from(await imageResponse.arrayBuffer())
    }
    
    const fileName = `${params.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`
    
    // Create form-data for WordPress media upload
    const formData = new FormData()
    formData.append('file', imageBuffer, {
      filename: fileName,
      contentType: 'image/png'
    })
    formData.append('title', params.title)
    
    // Convert form-data stream to buffer for Node.js fetch compatibility
    const chunks: Buffer[] = []
    const headers = formData.getHeaders()
    
    // Wait for form-data to finish and get all chunks
    const formDataBuffer = await new Promise<Buffer>((resolve, reject) => {
      formData.on('data', (chunk: any) => {
        // Convert string chunks to Buffer
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      })
      formData.on('end', () => {
        resolve(Buffer.concat(chunks))
      })
      formData.on('error', reject)
      formData.resume() // Start reading the stream
    })
    
    // WordPress Application Password authentication (different from Tutor LMS auth)
    const wpUsername = process.env.WORDPRESS_USERNAME || ''
    const wpAppPassword = process.env.WORDPRESS_APP_PASSWORD || ''
    
    // Upload to WordPress media library using WordPress Application Password
    const uploadResponse = await fetch(`${params.config.baseUrl}wp-json/wp/v2/media`, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${Buffer.from(`${wpUsername}:${wpAppPassword}`).toString('base64')}`,
        'Content-Type': headers['content-type'],
        'Content-Length': formDataBuffer.length.toString()
      },
      body: formDataBuffer
    })
    
    if (!uploadResponse.ok) {
      const errorText = await uploadResponse.text()
      logDebug('❌ WordPress upload failed:', { status: uploadResponse.status, error: errorText })
      throw new Error(`Failed to upload image: ${uploadResponse.status} - ${errorText}`)
    }
    
    const uploadResult = await uploadResponse.json()
    const mediaId = uploadResult.id
    
    logDebug('✅ Uploaded image to WordPress, media ID:', mediaId)
    
    return {
      success: true,
      mediaId: mediaId,
      url: uploadResult.source_url
    }
    
  } catch (error: any) {
    logDebug('❌ Image upload error:', error.message)
    logDebug('❌ Full error details:', { message: error.message, stack: error.stack })
    return {
      success: false,
      error: error.message
    }
  }
}

