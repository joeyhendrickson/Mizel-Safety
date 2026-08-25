import { NextRequest, NextResponse } from 'next/server'
import OpenAI from 'openai'
import { Pinecone } from '@pinecone-database/pinecone'
import pptxgen from 'pptxgenjs'

interface SlideData {
  title: string
  content: string[]
  slideNumber: number
}

export async function POST(request: NextRequest) {
  try {
    const { title, description, numberOfSlides } = await request.json()

    if (!title || !description || !numberOfSlides) {
      return NextResponse.json({
        success: false,
        message: 'Missing required fields: title, description, numberOfSlides'
      }, { status: 400 })
    }

    const openaiApiKey = process.env.OPENAI_API_KEY
    const pineconeApiKey = process.env.PINECONE_API_KEY

    if (!openaiApiKey) {
      return NextResponse.json({
        success: false,
        message: 'Missing OpenAI API key'
      }, { status: 500 })
    }

    const openai = new OpenAI({ apiKey: openaiApiKey })

    // Step 1: Query Pinecone for relevant content
    let contentText = ''
    if (pineconeApiKey) {
      try {
        const pc = new Pinecone({ apiKey: pineconeApiKey })
        const index = pc.index('mizelconsulting')

        // Generate embedding for the query
        const embeddingResponse = await openai.embeddings.create({
          model: "text-embedding-3-small",
          input: `${title}\n${description}`
        })

        const queryEmbedding = embeddingResponse.data[0].embedding

        // Query Pinecone
        const queryResponse = await index.namespace('site').query({
          vector: queryEmbedding,
          topK: 10,
          includeMetadata: true
        })

        // Extract relevant content
        if (queryResponse.matches && queryResponse.matches.length > 0) {
          const relevantTexts = queryResponse.matches
            .filter(match => match.score && match.score > 0.35)
            .map(match => {
              if (match.metadata) {
                return `From ${match.metadata.file_name}: ${match.metadata.text}`
              }
              return ''
            })
            .filter(text => text.length > 0)

          if (relevantTexts.length > 0) {
            contentText = relevantTexts.join('\n\n---\n\n')
          }
        }
      } catch (error) {
        console.error('Pinecone query error:', error)
        // Continue without Pinecone content if there's an error
      }
    }

    // Step 2: Generate slide content with AI
    const systemPrompt = `You are an expert presentation designer creating professional safety training presentations for Mizel Safety Consulting.

Your task is to create a comprehensive presentation deck based on the provided training materials and specifications.

PRESENTATION SPECIFICATIONS:
- Title: ${title}
- Description: ${description}
- Number of slides: ${numberOfSlides}

SLIDE GUIDELINES:
- Create a logical flow from introduction to conclusion
- Each slide should have a clear title and 3-5 bullet points
- Content should be concise and presentation-friendly (not paragraphs)
- Use professional language appropriate for workplace safety training
- Include practical examples and actionable information
- Base content on the provided training materials

SLIDE STRUCTURE:
1. Title slide (1 slide) - Include presentation title and subtitle
2. Content slides (${numberOfSlides - 2} slides) - Main presentation content
3. Closing slide (1 slide) - Summary or next steps

RESPONSE FORMAT:
Return a JSON object with this exact structure:
{
  "slides": [
    {
      "title": "Slide Title",
      "content": ["Bullet point 1", "Bullet point 2", "Bullet point 3"],
      "slideNumber": 1
    }
  ]
}

IMPORTANT:
- Create EXACTLY ${numberOfSlides} slides
- Use the provided training materials as the foundation for all content
- Ensure all content is accurate and based on the source materials
- Make content engaging and practical for live training
- DO NOT use markdown formatting symbols - write ONLY plain text`

    const userMessage = contentText
      ? `Please create a ${numberOfSlides}-slide presentation based on these training materials:\n\n${contentText}\n\nPresentation Requirements:\n- Title: ${title}\n- Description: ${description}\n- Number of slides: ${numberOfSlides}\n\nPlease return the slide structure as a JSON object following the exact format specified.`
      : `Please create a ${numberOfSlides}-slide presentation on the topic: ${title}\n\nDescription: ${description}\n\nNumber of slides: ${numberOfSlides}\n\nPlease return the slide structure as a JSON object following the exact format specified.`

    const completion = await openai.chat.completions.create({
      model: "gpt-5.6-luna",
      reasoning_effort: "none",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage }
      ],
      max_completion_tokens: 8000,
      response_format: { type: "json_object" }
    })

    const responseText = completion.choices[0]?.message?.content || ''
    
    // Parse the JSON response
    let slideData
    try {
      slideData = JSON.parse(responseText)
    } catch (parseError) {
      console.error('Error parsing slide data:', parseError)
      return NextResponse.json({
        success: false,
        message: 'Failed to parse slide data from AI response',
        error: parseError,
        rawResponse: responseText
      }, { status: 500 })
    }

    // Validate the slide data
    if (!slideData.slides || !Array.isArray(slideData.slides)) {
      return NextResponse.json({
        success: false,
        message: 'Invalid slide structure generated',
        slideData
      }, { status: 500 })
    }

    // Ensure we have the correct number of slides
    const slides = slideData.slides.slice(0, numberOfSlides)
    if (slides.length < numberOfSlides) {
      // Pad with placeholder slides if needed
      while (slides.length < numberOfSlides) {
        slides.push({
          title: `Slide ${slides.length + 1}`,
          content: ['Content to be added'],
          slideNumber: slides.length + 1
        })
      }
    }

    // Step 3: Generate PPTX file
    const pptx = new pptxgen()

    // Set presentation properties
    pptx.author = 'Mizel Safety Consulting'
    pptx.company = 'Mizel Safety Consulting'
    pptx.title = title
    pptx.subject = description

    // Define brand colors (Mizel Consulting blue)
    const brandBlue = '2563EB' // blue-600 equivalent
    const white = 'FFFFFF'
    const darkGray = '1F2937'

    // Create each slide
    slides.forEach((slide: SlideData, index: number) => {
      const slideObj = pptx.addSlide()

      // Title slide (first slide)
      if (index === 0) {
        slideObj.background = { color: brandBlue }
        
        // Add logo box with M in top right
        slideObj.addShape(pptx.ShapeType.rect, {
          x: 8.5,
          y: 0.3,
          w: 0.8,
          h: 0.8,
          fill: { color: white },
          line: { color: brandBlue, width: 2 }
        })

        slideObj.addText('M', {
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

        slideObj.addText(title, {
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

        if (description) {
          slideObj.addText(description, {
            x: 0.5,
            y: 4.0,
            w: 9.0,
            h: 1.0,
            fontSize: 24,
            color: white,
            align: 'center',
            valign: 'middle'
          })
        }

        slideObj.addText('Mizel Safety Consulting', {
          x: 0.5,
          y: 6.5,
          w: 9.0,
          h: 0.5,
          fontSize: 18,
          color: white,
          align: 'center',
          valign: 'middle'
        })
      } else {
        // Content slides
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
      }
    })

    // Generate the PPTX file as buffer
    const pptxBuffer = await pptx.write({ outputType: 'nodebuffer' }) as Buffer

    // Return the file
    return new NextResponse(pptxBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'Content-Disposition': `attachment; filename="${title.replace(/[^a-z0-9]/gi, '_')}.pptx"`
      }
    })

  } catch (error: any) {
    console.error('PPT generation error:', error)
    return NextResponse.json({
      success: false,
      message: 'Failed to generate presentation',
      error: error.message || error.toString()
    }, { status: 500 })
  }
}
