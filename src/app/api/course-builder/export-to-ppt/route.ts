import { NextRequest, NextResponse } from 'next/server'
import OpenAI from 'openai'
import pptxgen from 'pptxgenjs'
import { createClient } from '@supabase/supabase-js'

interface SlideData {
  title: string
  content: string[]
  slideNumber: number
}

export async function POST(request: NextRequest) {
  try {
    console.log('=== PPT Export Started ===')
    
    let supabaseCourseId
    try {
      const body = await request.json()
      supabaseCourseId = body.courseId
      console.log('Supabase Course ID received:', supabaseCourseId)
    } catch (parseError: any) {
      console.error('Error parsing request body:', parseError)
      return NextResponse.json({
        success: false,
        message: 'Invalid request body',
        error: parseError.message
      }, { status: 400 })
    }

    if (!supabaseCourseId) {
      return NextResponse.json({
        success: false,
        message: 'Course ID is required'
      }, { status: 400 })
    }

    // Look up the Tutor LMS course ID from Supabase
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || ''
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || ''
    
    let courseId: string | number = supabaseCourseId // Default to the provided ID
    
    if (supabaseUrl && supabaseKey) {
      try {
        const supabase = createClient(supabaseUrl, supabaseKey)
        console.log('Looking up course in Supabase to get Tutor LMS course ID...')
        
        const { data: course, error } = await supabase
          .from('courses')
          .select('id, title, lms_course_id')
          .eq('id', supabaseCourseId)
          .single()
        
        if (error) {
          console.error('Error fetching course from Supabase:', error)
          console.log('Will try to use provided courseId directly as Tutor LMS ID')
        } else if (course && course.lms_course_id) {
          courseId = course.lms_course_id
          console.log(`✅ Found Tutor LMS course ID: ${courseId} for course: "${course.title}"`)
        } else {
          console.warn(`⚠️ Course found in Supabase but lms_course_id is missing. Course: ${course?.title || 'Unknown'}`)
          console.log('Will try to use provided courseId directly as Tutor LMS ID')
        }
      } catch (supabaseError: any) {
        console.error('Error connecting to Supabase:', supabaseError)
        console.log('Will try to use provided courseId directly as Tutor LMS ID')
      }
    } else {
      console.log('Supabase not configured, using provided courseId directly as Tutor LMS ID')
    }
    
    console.log(`Using Tutor LMS course ID: ${courseId}`)

    const openaiApiKey = process.env.OPENAI_API_KEY

    if (!openaiApiKey) {
      console.error('Missing OpenAI API key')
      return NextResponse.json({
        success: false,
        message: 'Missing OpenAI API key'
      }, { status: 500 })
    }
    
    console.log('OpenAI API key configured')

    // Tutor LMS configuration
    const config = {
      baseUrl: process.env.TUTOR_BASE_URL || '',
      consumerKey: process.env.TUTOR_API_KEY || '',
      consumerSecret: process.env.TUTOR_API_SECRET || ''
    }

    if (!config.baseUrl || !config.consumerKey || !config.consumerSecret) {
      return NextResponse.json({
        success: false,
        message: 'Missing Tutor LMS configuration'
      }, { status: 500 })
    }

    const openai = new OpenAI({ apiKey: openaiApiKey })

    // Step 1: Fetch course details from Tutor LMS
    console.log(`\n=== FETCHING COURSE FROM TUTOR LMS ===`)
    console.log(`Course ID to fetch: ${courseId} (type: ${typeof courseId})`)
    console.log(`Tutor LMS Base URL: ${config.baseUrl}`)
    console.log(`API Endpoint: ${config.baseUrl}/wp-json/tutor/v1/courses/${courseId}`)
    
    const courseResponse = await fetch(`${config.baseUrl}/wp-json/tutor/v1/courses/${courseId}`, {
      method: 'GET',
      headers: {
        'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      }
    })

    console.log(`Course API Response Status: ${courseResponse.status} ${courseResponse.statusText}`)

    if (!courseResponse.ok) {
      const errorText = await courseResponse.text()
      console.error(`❌ Failed to fetch course from Tutor LMS`)
      console.error(`Status: ${courseResponse.status}`)
      console.error(`Error Response:`, errorText.substring(0, 1000))
      
      // Try alternative: search for course by name or get all courses
      console.log(`\nTrying alternative: Fetching all courses to find the correct one...`)
      const allCoursesResponse = await fetch(`${config.baseUrl}/wp-json/tutor/v1/courses?per_page=100`, {
        method: 'GET',
        headers: {
          'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        }
      })
      
      if (allCoursesResponse.ok) {
        const allCourses = await allCoursesResponse.json()
        const coursesList = Array.isArray(allCourses) ? allCourses : (allCourses.data || allCourses.courses || [])
        console.log(`Found ${coursesList.length} total courses in Tutor LMS`)
        console.log(`First 10 courses:`, coursesList.slice(0, 10).map((c: any) => ({
          id: c.ID || c.id,
          title: c.post_title || c.title || c.name
        })))
      }
      
      throw new Error(`Failed to fetch course from Tutor LMS: ${courseResponse.status} - ${errorText.substring(0, 500)}`)
    }

    const courseData = await courseResponse.json()
    console.log('\n=== COURSE DATA RECEIVED FROM TUTOR LMS ===')
    console.log('Course data keys:', Object.keys(courseData))
    console.log('Full course data (first 3000 chars):', JSON.stringify(courseData, null, 2).substring(0, 3000))
    
    // The Tutor API returns {code, message, data} structure, but we need the actual post data
    // Try to fetch the WordPress post directly to get title and content
    let courseTitle = 'Course Presentation'
    let courseDescription = ''
    
    // Try to get course title/description from WordPress REST API
    try {
      console.log(`Fetching WordPress post data for course ${courseId}...`)
      const wpPostResponse = await fetch(`${config.baseUrl}/wp-json/wp/v2/courses/${courseId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        }
      })
      
      if (wpPostResponse.ok) {
        const wpPostData = await wpPostResponse.json()
        courseTitle = wpPostData.title?.rendered || wpPostData.title || courseTitle
        courseDescription = wpPostData.content?.rendered || wpPostData.content || wpPostData.excerpt?.rendered || ''
        console.log(`✅ Got course title from WordPress API: "${courseTitle}"`)
      } else {
        console.log(`WordPress API returned ${wpPostResponse.status}, will try alternative methods`)
      }
    } catch (wpError: any) {
      console.log(`WordPress API error: ${wpError.message}, will try alternative methods`)
    }
    
    // Fallback: try to extract from courseData structure
    if (courseTitle === 'Course Presentation') {
      courseTitle = courseData.post_title || 
                    courseData.title || 
                    courseData.data?.post_title || 
                    courseData.data?.title ||
                    courseData.name ||
                    'Course Presentation'
    }
    
    if (!courseDescription) {
      courseDescription = courseData.post_content || 
                          courseData.description || 
                          courseData.data?.post_content || 
                          courseData.data?.description ||
                          courseData.content ||
                          ''
    }
    
    console.log('Course extracted:', {
      title: courseTitle,
      descriptionLength: courseDescription.length
    })

    // Step 2: Fetch course topics
    // Use the endpoint we know works: /wp-json/tutor/v1/topics?course_id=${courseId}
    console.log('\n=== FETCHING TOPICS ===')
    let topics: any[] = []
    
    try {
      // Strategy 1: Try Tutor API endpoint that we know works (from our test)
      console.log(`Trying Tutor API: GET /wp-json/tutor/v1/topics?course_id=${courseId}`)
      const tutorTopicsResponse = await fetch(`${config.baseUrl}/wp-json/tutor/v1/topics?course_id=${courseId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        }
      })

      console.log(`Topics API Response Status: ${tutorTopicsResponse.status} ${tutorTopicsResponse.statusText}`)

      if (tutorTopicsResponse.ok) {
        const tutorTopicsData = await tutorTopicsResponse.json()
        console.log('Topics response type:', typeof tutorTopicsData, Array.isArray(tutorTopicsData) ? 'array' : 'object')
        topics = Array.isArray(tutorTopicsData) ? tutorTopicsData : (tutorTopicsData.data || tutorTopicsData.topics || tutorTopicsData.items || [])
        console.log(`✅ Found ${topics.length} topics using Tutor API GET /topics?course_id=${courseId}`)
        
        if (topics.length > 0) {
          console.log('First topic sample:', JSON.stringify(topics[0], null, 2).substring(0, 500))
        }
      } else {
        const errorText = await tutorTopicsResponse.text()
        console.log(`❌ Tutor API /topics?course_id returned ${tutorTopicsResponse.status}:`, errorText.substring(0, 500))
        
        // Strategy 2: Try nested endpoint
        console.log(`Trying nested endpoint: GET /wp-json/tutor/v1/courses/${courseId}/topics`)
        const nestedResponse = await fetch(`${config.baseUrl}/wp-json/tutor/v1/courses/${courseId}/topics`, {
          method: 'GET',
          headers: {
            'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
            'Content-Type': 'application/json',
          }
        })

        if (nestedResponse.ok) {
          const nestedData = await nestedResponse.json()
          topics = Array.isArray(nestedData) ? nestedData : (nestedData.data || nestedData.topics || [])
          console.log(`✅ Found ${topics.length} topics using nested endpoint`)
        } else {
          const nestedError = await nestedResponse.text()
          console.log(`❌ Nested endpoint returned ${nestedResponse.status}:`, nestedError.substring(0, 500))
        }
      }
    } catch (fetchError: any) {
      console.error('❌ Error fetching topics:', fetchError)
      console.error('Error stack:', fetchError.stack)
    }

    if (!topics || topics.length === 0) {
      console.warn('⚠️ No topics found for course. Course may not have topics yet.')
      console.warn('This will result in an empty presentation. Please verify the course has content in Tutor LMS.')
    } else {
      console.log(`✅ Successfully fetched ${topics.length} topics`)
      topics.forEach((topic, index) => {
        const topicTitle = topic.post_title || topic.title || topic.topic_title || topic.name || 'Untitled'
        const topicId = topic.ID || topic.id || topic.topic_id
        console.log(`  Topic ${index + 1}: "${topicTitle}" (ID: ${topicId})`)
      })
    }

    // Step 3: Fetch lessons and quizzes for each topic
    const topicsWithContent = await Promise.all(
      (topics || []).map(async (topic: any) => {
        try {
          // Topics from Tutor API use uppercase ID, not lowercase id
          const topicId = topic.ID || topic.id || topic.topic_id
          if (!topicId) {
            console.warn(`Topic missing ID:`, topic)
            return { ...topic, lessons: [], quizzes: [] }
          }
          
          console.log(`\nProcessing topic ID: ${topicId} (type: ${typeof topicId})`)

          console.log(`Fetching lessons and quizzes for topic ${topicId}...`)
          let lessons: any[] = []
          let quizzes: any[] = []
          
          try {
            // Fetch lessons using the correct Tutor API endpoint
            console.log(`Trying Tutor API: GET /wp-json/tutor/v1/lessons?topic_id=${topicId}`)
            const tutorLessonsResponse = await fetch(`${config.baseUrl}/wp-json/tutor/v1/lessons?topic_id=${topicId}`, {
              method: 'GET',
              headers: {
                'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
                'Content-Type': 'application/json',
              }
            })

            if (tutorLessonsResponse.ok) {
              const tutorLessonsData = await tutorLessonsResponse.json()
              lessons = Array.isArray(tutorLessonsData) ? tutorLessonsData : (tutorLessonsData.data || tutorLessonsData.lessons || tutorLessonsData.items || [])
              console.log(`✅ Found ${lessons.length} lessons using Tutor API GET /lessons?topic_id=${topicId}`)
            } else {
              const errorText = await tutorLessonsResponse.text()
              console.log(`Tutor API /lessons?topic_id returned ${tutorLessonsResponse.status} for topic ${topicId}:`, errorText.substring(0, 500))
            }

            // Fetch quizzes for this topic
            console.log(`Trying to fetch quizzes for topic ${topicId}...`)
            const quizStrategies = [
              { name: 'Tutor API: /quizzes?topic_id', url: `${config.baseUrl}/wp-json/tutor/v1/quizzes?topic_id=${topicId}` },
              { name: 'Tutor API: /quizzes?course_id', url: `${config.baseUrl}/wp-json/tutor/v1/quizzes?course_id=${courseId}` },
              { name: 'Tutor API: /courses/{id}/quizzes', url: `${config.baseUrl}/wp-json/tutor/v1/courses/${courseId}/quizzes` }
            ]

            for (const strategy of quizStrategies) {
              try {
                const quizResponse = await fetch(strategy.url, {
                  method: 'GET',
                  headers: {
                    'Authorization': `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`,
                    'Content-Type': 'application/json',
                  }
                })

                if (quizResponse.ok) {
                  const quizData = await quizResponse.json()
                  let quizList = Array.isArray(quizData) ? quizData : (quizData.data || quizData.quizzes || quizData.items || [])
                  
                  // If fetching by course_id, filter by topic_id
                  if (strategy.name.includes('course_id') || strategy.name.includes('courses')) {
                    quizList = quizList.filter((q: any) => {
                      const quizTopicId = q.topic_id || q.quiz_topic_id || q.meta?._tutor_topic_id
                      return quizTopicId == topicId
                    })
                  }
                  
                  if (quizList.length > 0) {
                    quizzes = quizList
                    console.log(`✅ Found ${quizzes.length} quizzes using: ${strategy.name}`)
                    break
                  }
                } else {
                  console.log(`❌ ${strategy.name} returned ${quizResponse.status}`)
                }
              } catch (error: any) {
                console.log(`❌ ${strategy.name} error: ${error.message}`)
              }
            }
          } catch (fetchError: any) {
            console.error(`Error fetching content for topic ${topicId}:`, fetchError)
            console.error('Error stack:', fetchError.stack)
          }

          const topicTitle = topic.title?.rendered || topic.title || topic.topic_title || topic.name || `Topic ${topicId}`
          console.log(`Topic "${topicTitle}" has ${lessons?.length || 0} lessons and ${quizzes?.length || 0} quizzes`)
          
          // Log lesson details for debugging
          if (lessons && lessons.length > 0) {
            lessons.forEach((lesson: any, index: number) => {
              const lessonTitle = lesson.title?.rendered || lesson.post_title || lesson.title || lesson.lesson_title || lesson.name || 'Untitled'
              const hasContent = !!(lesson.content?.rendered || lesson.post_content || lesson.content || lesson.lesson_content)
              console.log(`  Lesson ${index + 1}: "${lessonTitle}" - Has content: ${hasContent}`)
            })
          }
          
          // Log quiz details for debugging
          if (quizzes && quizzes.length > 0) {
            quizzes.forEach((quiz: any, index: number) => {
              const quizTitle = quiz.post_title || quiz.title || quiz.quiz_title || quiz.name || 'Untitled'
              console.log(`  Quiz ${index + 1}: "${quizTitle}"`)
            })
          }
          
          return { 
            ...topic, 
            topic_title: topicTitle,
            lessons: lessons || [],
            quizzes: quizzes || []
          }
        } catch (error: any) {
          console.error(`Error processing topic ${topic.id || topic.topic_id}:`, error)
          return { ...topic, lessons: [], quizzes: [] }
        }
      })
    )

    // Helper function to strip HTML tags
    const stripHtml = (html: string) => {
      if (!html) return ''
      return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()
    }

    // Use the course title and description we extracted earlier (strip HTML from description)
    const finalCourseTitle = courseTitle
    const finalCourseDescription = stripHtml(courseDescription)

    // Step 4: Generate PPT slides structured like the course
    // Structure: Title slide -> Topics -> Lessons -> Quizzes
    const allSlides: SlideData[] = []

    // Add title slide with course title
    allSlides.push({
      title: finalCourseTitle,
      content: [
        finalCourseDescription || 'Professional safety training course',
        'Mizel Safety Consulting',
        new Date().getFullYear().toString()
      ],
      slideNumber: allSlides.length + 1
    })

    // Check if course has any content
    const totalLessons = topicsWithContent.reduce((sum, topic) => sum + (topic.lessons?.length || 0), 0)
    const totalQuizzes = topicsWithContent.reduce((sum, topic) => sum + (topic.quizzes?.length || 0), 0)
    console.log(`Total lessons found: ${totalLessons}`)
    console.log(`Total quizzes found: ${totalQuizzes}`)
    console.log(`Total topics: ${topicsWithContent.length}`)
    
    if (totalLessons === 0 && totalQuizzes === 0) {
      console.log('No lessons or quizzes found, creating overview slide from course description')
      // If no content, create a summary slide based on course description
      const overviewContent = finalCourseDescription 
        ? finalCourseDescription.split(/[.!?]+\s+/).slice(0, 6).filter((s: string) => s.trim().length > 0)
        : ['Course content is being developed', 'This course is currently in draft status', 'Content will be available soon']
      
      if (overviewContent.length === 0) {
        overviewContent.push('Course overview', 'This course is currently being developed')
      }
      
      allSlides.push({
        title: 'Course Overview',
        content: overviewContent,
        slideNumber: allSlides.length + 1
      })
    } else {
      // Generate slides for each topic, lesson, and quiz
      for (const topic of topicsWithContent) {
        // Handle WordPress REST API format and Tutor API format
        const topicTitle = topic.topic_title || 
                          topic.title?.rendered || 
                          topic.title || 
                          topic.name || 
                          'Topic'
        const topicSummary = stripHtml(
          topic.topic_summary || 
          topic.summary || 
          topic.excerpt?.rendered ||
          topic.content?.rendered ||
          ''
        )

        // Generate enhanced content for each lesson
        for (const lesson of topic.lessons || []) {
          // Handle WordPress REST API format (content.rendered, title.rendered) and Tutor API format
          const lessonTitle = lesson.title?.rendered || 
                             lesson.post_title || 
                             lesson.title || 
                             lesson.lesson_title || 
                             lesson.name || 
                             'Lesson'
          // Get lesson content - check multiple possible fields from WordPress REST API and Tutor LMS
          const lessonContent = stripHtml(
            lesson.content?.rendered || 
            lesson.post_content || 
            lesson.content || 
            lesson.lesson_content || 
            lesson.description || 
            lesson.excerpt?.rendered ||
            ''
          )
          
          console.log(`Processing lesson: ${lessonTitle}, content length: ${lessonContent.length}`)

          // Create prompt for AI to generate presentation-friendly slide content
          const systemPrompt = `You are an expert presentation designer creating professional safety training presentation slides for Mizel Safety Consulting.

Your task is to create a single slide with presentation-friendly content based on the provided lesson information and training materials.

SLIDE GUIDELINES:
- Create a clear, concise slide title
- Generate 3-6 bullet points that are presentation-friendly (not paragraphs)
- Content should be concise and easy to read during live training
- Use professional language appropriate for workplace safety training
- Include practical examples and actionable information
- Base content on the provided training materials and lesson content

RESPONSE FORMAT:
Return a JSON object with this exact structure:
{
  "title": "Slide Title",
  "content": ["Bullet point 1", "Bullet point 2", "Bullet point 3"],
  "slideNumber": 1
}

IMPORTANT:
- DO NOT use markdown formatting symbols - write ONLY plain text
- Keep bullet points concise (one line each, max 80 characters)
- Ensure content is accurate and based on the source materials`

          // Build user message with the actual course content from Tutor LMS
          const userMessage = `Create a presentation slide for this lesson from the course "${finalCourseTitle}":

LESSON INFORMATION:
- Lesson Title: ${lessonTitle}
- Full Lesson Content: ${lessonContent || 'No content available'}

TOPIC CONTEXT:
- Topic: ${topicTitle}
- Topic Summary: ${topicSummary || 'No summary available'}

COURSE CONTEXT:
- Course Title: ${finalCourseTitle}
- Course Description: ${finalCourseDescription || 'No description available'}

INSTRUCTIONS:
Create a single presentation slide with:
1. A clear, concise slide title (based on the lesson title)
2. 3-6 concise bullet points that:
   - Summarize the key points from the lesson content provided above
   - Are presentation-friendly (one line each, max 80 characters)
   - Are suitable for live training delivery
   - Use the actual lesson content from the course

IMPORTANT: Use ONLY the lesson content provided above. Do not add external information or references.`

          try {
            console.log(`Generating slide for lesson: ${lessonTitle}`)
            
            // Try gpt-4.1-mini first, fallback to gpt-4o-mini if not available
            let completion
            try {
              completion = await openai.chat.completions.create({
                model: "gpt-4.1-mini",
                messages: [
                  { role: "system", content: systemPrompt },
                  { role: "user", content: userMessage }
                ],
                max_tokens: 1000,
                temperature: 0.7,
                response_format: { type: "json_object" }
              })
            } catch (modelError: any) {
              // If gpt-4.1-mini fails, try gpt-4o-mini as fallback
              if (modelError.message?.includes('model') || modelError.code === 'model_not_found') {
                console.log(`gpt-4.1-mini not available, trying gpt-4o-mini...`)
                completion = await openai.chat.completions.create({
                  model: "gpt-4o-mini",
                  messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userMessage }
                  ],
                  max_tokens: 1000,
                  temperature: 0.7,
                  response_format: { type: "json_object" }
                })
              } else {
                throw modelError
              }
            }

            const responseText = completion.choices[0]?.message?.content || ''
            console.log(`Received response for lesson ${lessonTitle}, length: ${responseText.length}`)
            
            // Try to extract JSON from response (in case there's extra text)
            let slideData
            try {
              const jsonMatch = responseText.match(/\{[\s\S]*\}/)
              if (jsonMatch) {
                slideData = JSON.parse(jsonMatch[0])
              } else {
                slideData = JSON.parse(responseText)
              }
            } catch (parseError: any) {
              console.error(`Error parsing JSON for lesson ${lessonTitle}:`, parseError)
              console.error(`Response text: ${responseText.substring(0, 500)}`)
              throw new Error(`Failed to parse AI response: ${parseError.message}`)
            }

            if (slideData.title && slideData.content && Array.isArray(slideData.content)) {
              allSlides.push({
                title: slideData.title,
                content: slideData.content,
                slideNumber: allSlides.length + 1
              })
              console.log(`Successfully generated slide for lesson: ${lessonTitle}`)
            } else {
              console.warn(`Invalid slide data structure for lesson ${lessonTitle}, using fallback`)
              // Fallback: use lesson data directly
              allSlides.push({
                title: lessonTitle,
                content: lessonContent ? lessonContent.split(/[.!?]+\s+/).slice(0, 6).filter((s: string) => s.trim().length > 0) : ['Content available in the course'],
                slideNumber: allSlides.length + 1
              })
            }
          } catch (error: any) {
            console.error(`Error generating slide for lesson ${lessonTitle}:`, error)
            console.error(`Error details:`, {
              message: error.message,
              name: error.name,
              code: error.code,
              status: error.status
            })
            // Fallback: use lesson data directly
            allSlides.push({
              title: lessonTitle,
              content: lessonContent ? lessonContent.split(/[.!?]+\s+/).slice(0, 6).filter((s: string) => s.trim().length > 0) : ['Content available in the course'],
              slideNumber: allSlides.length + 1
            })
          }
        }

        // Generate slides for each quiz in this topic
        for (const quiz of topic.quizzes || []) {
          const quizTitle = quiz.post_title || quiz.title || quiz.quiz_title || quiz.name || 'Quiz'
          const quizDescription = stripHtml(
            quiz.post_content || 
            quiz.content || 
            quiz.quiz_description || 
            quiz.description || 
            ''
          )

          console.log(`Processing quiz: ${quizTitle}`)

          // Create prompt for quiz slide
          const quizSystemPrompt = `You are an expert presentation designer creating professional safety training presentation slides for Mizel Safety Consulting.

Your task is to create a single slide for a quiz/assessment section.

SLIDE GUIDELINES:
- Create a clear, concise slide title (e.g., "Quiz: [Quiz Title]" or "Assessment: [Quiz Title]")
- Generate 3-5 bullet points that summarize what will be assessed
- Content should indicate this is an assessment/quiz section
- Use professional language appropriate for workplace safety training

RESPONSE FORMAT:
Return a JSON object with this exact structure:
{
  "title": "Quiz: Quiz Title",
  "content": ["Bullet point 1", "Bullet point 2", "Bullet point 3"],
  "slideNumber": 1
}

IMPORTANT:
- DO NOT use markdown formatting symbols - write ONLY plain text
- Keep bullet points concise (one line each, max 80 characters)
- Make it clear this is an assessment/quiz section`

          const quizUserMessage = `Create a presentation slide for this quiz from the course "${finalCourseTitle}":

QUIZ INFORMATION:
- Quiz Title: ${quizTitle}
- Quiz Description: ${quizDescription || 'Assessment for this section'}

TOPIC CONTEXT:
- Topic: ${topicTitle}
- Topic Summary: ${topicSummary || 'No summary available'}

INSTRUCTIONS:
Create a single presentation slide with:
1. A clear, concise slide title indicating this is a quiz/assessment (e.g., "Quiz: [Quiz Title]")
2. 3-5 concise bullet points that:
   - Describe what will be assessed in this quiz
   - Are presentation-friendly (one line each, max 80 characters)
   - Are suitable for live training delivery

IMPORTANT: Use ONLY the quiz information provided above.`

          try {
            console.log(`Generating slide for quiz: ${quizTitle}`)
            
            let completion
            try {
              completion = await openai.chat.completions.create({
                model: "gpt-4.1-mini",
                messages: [
                  { role: "system", content: quizSystemPrompt },
                  { role: "user", content: quizUserMessage }
                ],
                max_tokens: 1000,
                temperature: 0.7,
                response_format: { type: "json_object" }
              })
            } catch (modelError: any) {
              if (modelError.message?.includes('model') || modelError.code === 'model_not_found') {
                console.log(`gpt-4.1-mini not available, trying gpt-4o-mini...`)
                completion = await openai.chat.completions.create({
                  model: "gpt-4o-mini",
                  messages: [
                    { role: "system", content: quizSystemPrompt },
                    { role: "user", content: quizUserMessage }
                  ],
                  max_tokens: 1000,
                  temperature: 0.7,
                  response_format: { type: "json_object" }
                })
              } else {
                throw modelError
              }
            }

            const responseText = completion.choices[0]?.message?.content || ''
            let quizSlideData
            try {
              const jsonMatch = responseText.match(/\{[\s\S]*\}/)
              if (jsonMatch) {
                quizSlideData = JSON.parse(jsonMatch[0])
              } else {
                quizSlideData = JSON.parse(responseText)
              }
            } catch (parseError) {
              console.error(`Error parsing JSON for quiz ${quizTitle}:`, parseError)
              throw parseError
            }

            if (quizSlideData.title && quizSlideData.content && Array.isArray(quizSlideData.content)) {
              allSlides.push({
                title: quizSlideData.title,
                content: quizSlideData.content,
                slideNumber: allSlides.length + 1
              })
              console.log(`Successfully generated slide for quiz: ${quizTitle}`)
            } else {
              console.warn(`Invalid quiz slide data structure for ${quizTitle}, using fallback`)
              allSlides.push({
                title: `Quiz: ${quizTitle}`,
                content: quizDescription ? [quizDescription] : ['Assessment for this section'],
                slideNumber: allSlides.length + 1
              })
            }
          } catch (error: any) {
            console.error(`Error generating slide for quiz ${quizTitle}:`, error)
            // Fallback: use quiz data directly
            allSlides.push({
              title: `Quiz: ${quizTitle}`,
              content: quizDescription ? [quizDescription] : ['Assessment for this section'],
              slideNumber: allSlides.length + 1
            })
          }
        }
      }
    }

    // Step 6: Generate PPTX file with AI-generated slides
    console.log(`Generating PPTX with ${allSlides.length} slides`)
    
    // Ensure we have at least one slide
    if (allSlides.length === 0) {
      console.log('No slides generated, creating default slide')
      allSlides.push({
        title: finalCourseTitle,
        content: [
          finalCourseDescription || 'Course content',
          'Professional safety training',
          'Comprehensive curriculum'
        ],
        slideNumber: 1
      })
    }
    
    try {
      const pptx = new pptxgen()

      // Set presentation properties
      pptx.author = 'Mizel Safety Consulting'
      pptx.company = 'Mizel Safety Consulting'
      pptx.title = finalCourseTitle
      pptx.subject = finalCourseDescription

      // Define brand colors
      const brandBlue = '2563EB'
      const white = 'FFFFFF'
      const darkGray = '1F2937'

    // Title slide
    const titleSlide = pptx.addSlide()
    titleSlide.background = { color: brandBlue }

    // Add logo box with M in top right
    titleSlide.addShape(pptx.ShapeType.rect, {
      x: 8.5,
      y: 0.3,
      w: 0.8,
      h: 0.8,
      fill: { color: white },
      line: { color: brandBlue, width: 2 }
    })

    titleSlide.addText('M', {
      x: 8.6,
      y: 0.45,
      w: 0.6,
      h: 0.5,
      fontSize: 28,
      bold: true,
      color: brandBlue,
      align: 'center',
      valign: 'middle'
    })

    titleSlide.addText(finalCourseTitle, {
      x: 0.5,
      y: 2.0,
      w: 9.0,
      h: 1.5,
      fontSize: 44,
      bold: true,
      color: white,
      align: 'center',
      valign: 'middle'
    })

    if (finalCourseDescription) {
      // Truncate description if too long
      const shortDesc = finalCourseDescription.length > 200 ? finalCourseDescription.substring(0, 200) + '...' : finalCourseDescription
      titleSlide.addText(shortDesc, {
        x: 0.5,
        y: 4.0,
        w: 9.0,
        h: 1.0,
        fontSize: 20,
        color: white,
        align: 'center',
        valign: 'middle'
      })
    }

    titleSlide.addText('Mizel Safety Consulting', {
      x: 0.5,
      y: 6.5,
      w: 9.0,
      h: 0.5,
      fontSize: 18,
      color: white,
      align: 'center',
      valign: 'middle'
    })

    // Add all AI-generated slides
    allSlides.forEach((slide: SlideData) => {
      const slideObj = pptx.addSlide()

      // Add logo box with M in top right corner
      slideObj.addShape(pptx.ShapeType.rect, {
        x: 8.5,
        y: 0.3,
        w: 0.8,
        h: 0.8,
        fill: { color: brandBlue },
        line: { color: brandBlue, width: 0 }
      })

      slideObj.addText('M', {
        x: 8.6,
        y: 0.45,
        w: 0.6,
        h: 0.5,
        fontSize: 28,
        bold: true,
        color: white,
        align: 'center',
        valign: 'middle'
      })

      // Slide title
      slideObj.addText(slide.title, {
        x: 0.5,
        y: 0.5,
        w: 8.0,
        h: 0.8,
        fontSize: 32,
        bold: true,
        color: brandBlue,
        align: 'left'
      })

      // Add divider line
      slideObj.addShape(pptx.ShapeType.rect, {
        x: 0.5,
        y: 1.3,
        w: 9.0,
        h: 0.05,
        fill: { color: brandBlue }
      })

      // Add bullet points
      const contentY = 1.6
      const lineHeight = 0.6
      const maxBullets = Math.min(slide.content.length, 6) // Limit to 6 bullets per slide
      
      slide.content.slice(0, maxBullets).forEach((bullet: string, bulletIndex: number) => {
        slideObj.addText(bullet, {
          x: 0.8,
          y: contentY + (bulletIndex * lineHeight),
          w: 8.5,
          h: lineHeight,
          fontSize: 18,
          color: darkGray,
          align: 'left',
          bullet: true
        })
      })
    })

    // Add closing slide
    const closingSlide = pptx.addSlide()
    closingSlide.background = { color: brandBlue }

    closingSlide.addShape(pptx.ShapeType.rect, {
      x: 8.5,
      y: 0.3,
      w: 0.8,
      h: 0.8,
      fill: { color: white },
      line: { color: brandBlue, width: 2 }
    })

    closingSlide.addText('M', {
      x: 8.6,
      y: 0.45,
      w: 0.6,
      h: 0.5,
      fontSize: 28,
      bold: true,
      color: brandBlue,
      align: 'center',
      valign: 'middle'
    })

    closingSlide.addText('Thank You', {
      x: 0.5,
      y: 2.5,
      w: 9.0,
      h: 1.5,
      fontSize: 48,
      bold: true,
      color: white,
      align: 'center',
      valign: 'middle'
    })

    closingSlide.addText('Mizel Safety Consulting', {
      x: 0.5,
      y: 5.0,
      w: 9.0,
      h: 0.5,
      fontSize: 18,
      color: white,
      align: 'center',
      valign: 'middle'
    })

      // Generate the PPTX file as buffer
      console.log('Writing PPTX buffer...')
      const pptxBuffer = await pptx.write({ outputType: 'nodebuffer' }) as Buffer
      console.log(`PPTX buffer generated, size: ${pptxBuffer.length} bytes`)

      // Return the file
      const fileName = finalCourseTitle.replace(/[^a-z0-9]/gi, '_')
      console.log('=== PPT Export Completed Successfully ===')
      return new NextResponse(pptxBuffer, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          'Content-Disposition': `attachment; filename="${fileName}.pptx"`
        }
      })
    } catch (pptxError: any) {
      console.error('Error generating PPTX file:', pptxError)
      throw new Error(`Failed to generate PPTX file: ${pptxError.message || pptxError.toString()}`)
    }

  } catch (error: any) {
    // Log comprehensive error information
    console.error('=== PPT Export Error ===')
    console.error('Error type:', error?.constructor?.name)
    console.error('Error message:', error?.message)
    console.error('Error stack:', error?.stack)
    console.error('Error details:', {
      message: error?.message,
      name: error?.name,
      cause: error?.cause,
      code: error?.code,
      status: error?.status,
      statusCode: error?.statusCode
    })
    
    // If it's a known error type, provide more specific message
    let errorMessage = 'Failed to export course to PowerPoint'
    if (error?.message) {
      errorMessage = error.message
    } else if (typeof error === 'string') {
      errorMessage = error
    } else if (error?.toString) {
      errorMessage = error.toString()
    }
    
    // Ensure we always return a proper JSON error response
    return NextResponse.json({
      success: false,
      message: errorMessage,
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? {
        stack: error?.stack,
        name: error?.name
      } : undefined
    }, { 
      status: 500,
      headers: {
        'Content-Type': 'application/json'
      }
    })
  }
}
