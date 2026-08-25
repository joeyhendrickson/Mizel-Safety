import OpenAI from 'openai'

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })

interface SEOGenerationResult {
  seo_title: string
  seo_description: string
  seo_keywords: string[]
  focus_keyword: string
}

export async function generateSEOForBlogPost(
  title: string,
  content: string,
  category?: string,
  description?: string
): Promise<SEOGenerationResult> {
  try {
    const prompt = `You are an SEO expert specializing in workplace safety, OSHA training, and safety consulting. Analyze this blog post and generate optimized SEO metadata.

Title: ${title}
${category ? `Category: ${category}` : ''}
${description ? `Description: ${description}` : ''}
Content Preview: ${content.substring(0, 1000)}...

Generate SEO-optimized metadata following these requirements:

1. SEO Title (50-60 characters):
   - Compelling, keyword-rich title for search results
   - Include primary keyword near the beginning
   - Make it click-worthy while being accurate
   - Do NOT include the brand name or "| Mizel Consulting"
   - Format: Just the title text, nothing else

2. SEO Description (150-160 characters):
   - Engaging meta description that encourages clicks
   - Include primary keyword naturally
   - Summarize the key value/benefit
   - Include a call-to-action if appropriate
   - Format: Plain text description

3. SEO Keywords (5-10 keywords):
   - Relevant keywords for workplace safety/OSHA training
   - Mix of broad and specific terms
   - Include industry-specific terms (OSHA, safety training, workplace safety, etc.)
   - Format: Array of keyword strings

4. Focus Keyword (single primary keyword):
   - The main keyword this post should rank for
   - Should be in the title
   - 2-5 words typically
   - Format: Single keyword phrase string

Requirements:
- Focus on workplace safety, OSHA training, construction safety, industrial safety topics
- Use action-oriented language where appropriate
- Include location-based terms if relevant to the content
- Optimize for search intent (informational, commercial, navigational)
- Ensure keywords are relevant and natural

Return your response as a JSON object with these exact keys:
{
  "seo_title": "string (50-60 chars)",
  "seo_description": "string (150-160 chars)",
  "seo_keywords": ["keyword1", "keyword2", ...],
  "focus_keyword": "string"
}`

    const response = await openai.chat.completions.create({
      model: 'gpt-5.6-luna',
      reasoning_effort: 'none',
      messages: [
        {
          role: 'system',
          content: 'You are an SEO expert. Return only valid JSON, no markdown formatting, no code blocks, just pure JSON.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      response_format: { type: 'json_object' }
    })

    const content = response.choices[0]?.message?.content
    if (!content) {
      throw new Error('No content returned from OpenAI')
    }

    // Parse JSON response
    const seoData = JSON.parse(content)

    // Validate and clean the data
    const seo_title = (seoData.seo_title || title).substring(0, 60).trim()
    const seo_description = (seoData.seo_description || description || '').substring(0, 160).trim()
    const seo_keywords = Array.isArray(seoData.seo_keywords) 
      ? seoData.seo_keywords.slice(0, 10).map((k: string) => k.trim())
      : []
    const focus_keyword = (seoData.focus_keyword || '').trim() || seo_keywords[0] || ''

    return {
      seo_title,
      seo_description,
      seo_keywords,
      focus_keyword
    }
  } catch (error: any) {
    console.error('Error generating SEO:', error)
    
    // Fallback to basic SEO if AI generation fails
    const fallbackKeywords = extractFallbackKeywords(title, content)
    return {
      seo_title: title.substring(0, 60),
      seo_description: (description || content.substring(0, 157) + '...').substring(0, 160),
      seo_keywords: fallbackKeywords,
      focus_keyword: fallbackKeywords[0] || ''
    }
  }
}

function extractFallbackKeywords(title: string, content: string): string[] {
  const commonSafetyTerms = [
    'OSHA', 'safety training', 'workplace safety', 'construction safety',
    'safety certification', 'safety compliance', 'hazard identification',
    'safety protocols', 'safety standards', 'safety regulations'
  ]
  
  const titleWords = title.toLowerCase().split(/\s+/).filter(w => w.length > 3)
  const keywords = [...titleWords.slice(0, 5)]
  
  // Add relevant common terms
  const contentLower = content.toLowerCase()
  commonSafetyTerms.forEach(term => {
    if (contentLower.includes(term.toLowerCase()) && !keywords.includes(term)) {
      keywords.push(term)
    }
  })
  
  return keywords.slice(0, 10)
}
