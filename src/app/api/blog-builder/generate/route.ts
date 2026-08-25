import { NextRequest, NextResponse } from 'next/server'
import { supabase } from '@/lib/supabaseClient'
import OpenAI from 'openai'
import { generateSEOForBlogPost } from '@/lib/seo-generator'

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
})

export async function POST(request: NextRequest) {
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const sendProgress = (progress: number, step: string, message?: string) => {
        const data = JSON.stringify({ type: 'progress', progress, step, message })
        controller.enqueue(encoder.encode(`data: ${data}\n\n`))
      }

      const sendError = (error: string) => {
        const data = JSON.stringify({ type: 'error', message: error })
        controller.enqueue(encoder.encode(`data: ${data}\n\n`))
        controller.close()
      }

      try {
        sendProgress(10, 'Parsing request...', '📝 Reading blog post details...')

        const formData = await request.formData()
        const title = formData.get('title') as string
        const description = formData.get('description') as string
        const generateImage = formData.get('generateImage') === 'true'
        const categoryId = formData.get('categoryId') as string || null
        const tagsJson = formData.get('tags') as string
        const tags = tagsJson ? JSON.parse(tagsJson) : []
        const imageFile = formData.get('image') as File | null

        if (!title || !description) {
          sendError('Title and description are required')
          return
        }

        sendProgress(20, 'Generating content...', '🤖 Generating blog post content with AI...')

        // Generate blog post content using GPT-5.6 Luna
        const contentResponse = await openai.chat.completions.create({
          model: 'gpt-5.6-luna',
          reasoning_effort: 'none',
          messages: [
            {
              role: 'system',
              content: `You are a professional blog writer specializing in workplace safety, OSHA training, and safety consulting. Write comprehensive, well-structured blog posts that are informative, engaging, and professional. Use clear headings, bullet points, and examples where appropriate. Do NOT use markdown formatting symbols like ### or ** in your response - write plain text that will be displayed as HTML.`
            },
            {
              role: 'user',
              content: `Write a comprehensive blog post with the following details:

Title: ${title}

Description: ${description}

Requirements:
- Write in a professional, informative tone
- Include an engaging introduction
- Provide detailed, actionable content
- Use clear structure with logical flow
- Include practical examples and tips where relevant
- Write a strong conclusion
- Do NOT use markdown formatting (no ###, **, etc.)
- Write plain text that will be converted to HTML`
            }
          ],
        })

        const content = contentResponse.choices[0]?.message?.content || ''
        
        if (!content) {
          sendError('Failed to generate blog post content')
          return
        }

        sendProgress(50, 'Processing image...', generateImage ? '🎨 Generating image with AI...' : '📤 Uploading image...')

        let featuredImageUrl = ''
        let featuredImageAlt = title

        if (generateImage) {
          // Generate image using gpt-image-2
          try {
            const imageResponse = await openai.images.generate({
              model: 'gpt-image-2-2026-04-21',
              prompt: `Professional blog post featured image for: ${title}. ${description}. Style: clean, modern, professional, suitable for workplace safety blog.`,
              size: '1024x1024',
              quality: 'high',
              n: 1
            })

            const imageBase64 = imageResponse.data?.[0]?.b64_json

            if (!imageBase64) {
              sendProgress(60, 'Image generation failed, continuing...', '⚠️ Image generation failed, continuing without image')
            } else {
              // Upload generated image to Supabase storage
              const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.png`
              const filePath = `blog-images/${fileName}`
              const buffer = Buffer.from(imageBase64, 'base64')

              try {
                const { error: uploadError } = await supabase.storage
                  .from('blog-images')
                  .upload(filePath, buffer, {
                    contentType: 'image/png',
                    upsert: false
                  })

                if (uploadError) {
                  if (uploadError.message?.includes('Bucket not found') || uploadError.message?.includes('not found')) {
                    sendProgress(60, 'Storage bucket not found', '⚠️ Blog images storage bucket not found. Continuing without image.')
                  } else {
                    console.error('Upload error:', uploadError)
                    sendProgress(60, 'Image upload failed', `⚠️ Image upload failed: ${uploadError.message}. Continuing without image.`)
                  }
                } else {
                  const { data: urlData } = supabase.storage
                    .from('blog-images')
                    .getPublicUrl(filePath)

                  featuredImageUrl = urlData.publicUrl
                  sendProgress(60, 'Image generated', '✅ AI image generated and uploaded successfully')
                }
              } catch (storageError: any) {
                console.error('Storage error:', storageError)
                sendProgress(60, 'Image upload failed', `⚠️ Image upload failed: ${storageError.message}. Continuing without image.`)
              }
            }
          } catch (imageError: any) {
            console.error('Image generation error:', imageError)
            sendProgress(60, 'Image generation failed', '⚠️ Image generation failed, continuing without image')
          }
        } else if (imageFile) {
          // Upload image to Supabase storage
          try {
            const fileExt = imageFile.name.split('.').pop()
            const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`
            const filePath = `blog-images/${fileName}`

            // Convert file to array buffer
            const arrayBuffer = await imageFile.arrayBuffer()
            const buffer = Buffer.from(arrayBuffer)

            // Upload to Supabase storage
            try {
              const { data: uploadData, error: uploadError } = await supabase.storage
                .from('blog-images')
                .upload(filePath, buffer, {
                  contentType: imageFile.type,
                  upsert: false
                })

              if (uploadError) {
                // Check if bucket doesn't exist
                if (uploadError.message?.includes('Bucket not found') || uploadError.message?.includes('not found')) {
                  sendProgress(60, 'Storage bucket not found', '⚠️ Blog images storage bucket not found. Please create a "blog-images" bucket in Supabase Storage. Continuing without image.')
                } else {
                  console.error('Upload error:', uploadError)
                  sendProgress(60, 'Image upload failed', `⚠️ Image upload failed: ${uploadError.message}. Continuing without image.`)
                }
              } else {
                // Get public URL
                const { data: urlData } = supabase.storage
                  .from('blog-images')
                  .getPublicUrl(filePath)

                featuredImageUrl = urlData.publicUrl
                sendProgress(60, 'Image uploaded', '✅ Image uploaded successfully')
              }
            } catch (storageError: any) {
              console.error('Storage error:', storageError)
              sendProgress(60, 'Image upload failed', `⚠️ Image upload failed: ${storageError.message}. Continuing without image.`)
            }
          } catch (uploadError: any) {
            console.error('Image upload error:', uploadError)
            sendProgress(60, 'Image upload failed', '⚠️ Image upload failed, continuing without image')
          }
        }

        sendProgress(70, 'Generating SEO metadata...', '🔍 Generating SEO-optimized keywords and meta tags...')

        // Get category name if categoryId is provided
        let categoryName = null
        if (categoryId) {
          const { data: categoryData } = await supabase
            .from('blog_categories')
            .select('name')
            .eq('id', categoryId)
            .single()
          categoryName = categoryData?.name || null
        }

        // Generate SEO metadata using AI
        const seoData = await generateSEOForBlogPost(title, content, categoryName || undefined, description)

        sendProgress(80, 'Creating blog post...', '💾 Saving blog post to database...')

        // Generate slug from title
        const slug = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')
          .substring(0, 100)

        // Calculate read time (average 200 words per minute)
        const wordCount = content.split(/\s+/).length
        const readTimeMinutes = Math.max(1, Math.ceil(wordCount / 200))

        // Create excerpt from first 150 characters
        const excerpt = content.substring(0, 150).replace(/\n/g, ' ') + '...'

        // Insert blog post into database with SEO data
        const { data: postData, error: postError } = await supabase
          .from('blog_posts')
          .insert({
            title,
            slug,
            excerpt,
            content,
            featured_image_url: featuredImageUrl || null,
            featured_image_alt: featuredImageAlt,
            author_name: 'Kris Mizel',
            author_bio: 'Certified safety professional with years of experience in OSHA training and workplace safety.',
            category_id: categoryId || null,
            tags: tags.length > 0 ? tags : [],
            status: 'draft',
            read_time_minutes: readTimeMinutes,
            seo_title: seoData.seo_title,
            seo_description: seoData.seo_description,
            seo_keywords: seoData.seo_keywords,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          })
          .select()
          .single()

        if (postError) {
          console.error('Database error:', postError)
          sendError(`Failed to save blog post: ${postError.message}`)
          return
        }

        sendProgress(100, 'Complete', '✅ Blog post created successfully!')

        const completeData = JSON.stringify({
          type: 'complete',
          post: postData,
          message: 'Blog post created successfully!'
        })
        controller.enqueue(encoder.encode(`data: ${completeData}\n\n`))
        controller.close()

      } catch (error: any) {
        console.error('Blog generation error:', error)
        sendError(error.message || 'An unexpected error occurred')
      }
    }
  })

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    }
  })
}

