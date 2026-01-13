'use client'

import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'

const BlogBuilder = () => {
  const router = useRouter()
  const [adminUser, setAdminUser] = useState<any>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [progress, setProgress] = useState(0)
  const [currentStep, setCurrentStep] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const [showProgressModal, setShowProgressModal] = useState(false)
  const [createdPost, setCreatedPost] = useState<any>(null)
  const [existingPosts, setExistingPosts] = useState<any[]>([])
  const [loadingPosts, setLoadingPosts] = useState(false)
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null)

  // Blog form state
  const [blogData, setBlogData] = useState({
    title: '',
    description: '',
    generateImage: false, // Checkbox for AI image generation
    uploadedImage: null as File | null,
    categoryId: '',
    tags: [] as string[]
  })
  const [tagsInput, setTagsInput] = useState('') // Raw input for tags

  const [categories, setCategories] = useState<any[]>([])

  useEffect(() => {
    checkAdminAuth()
    fetchCategories()
    fetchExistingPosts()
  }, [])

  const checkAdminAuth = () => {
    try {
      const adminSession = localStorage.getItem('adminSession')
      if (adminSession) {
        const sessionData = JSON.parse(adminSession)
        const now = Date.now()
        if (now - sessionData.timestamp < 24 * 60 * 60 * 1000) {
          setAdminUser(sessionData.admin)
          setAuthLoading(false)
          return
        } else {
          localStorage.removeItem('adminSession')
        }
      }
      router.push('/login')
    } catch (error) {
      console.error('Error checking admin auth:', error)
      router.push('/login')
    } finally {
      setAuthLoading(false)
    }
  }

  const fetchCategories = async () => {
    try {
      const { data, error } = await supabase
        .from('blog_categories')
        .select('*')
        .eq('is_active', true)
        .order('name')

      if (error) throw error
      setCategories(data || [])
    } catch (error) {
      console.error('Error fetching categories:', error)
    }
  }

  const fetchExistingPosts = async () => {
    setLoadingPosts(true)
    try {
      const { data, error } = await supabase
        .from('blog_posts')
        .select('id, title, slug, status, published_at, featured_image_url, created_at')
        .order('created_at', { ascending: false })

      if (error) throw error
      setExistingPosts(data || [])
    } catch (error) {
      console.error('Error fetching posts:', error)
    } finally {
      setLoadingPosts(false)
    }
  }

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      // Validate file type
      if (!file.type.startsWith('image/')) {
        alert('Please upload an image file')
        return
      }
      // Validate file size (max 10MB)
      if (file.size > 10 * 1024 * 1024) {
        alert('Image size must be less than 10MB')
        return
      }
      setBlogData({ ...blogData, uploadedImage: file, generateImage: false })
    }
  }

  const handleGenerate = async () => {
    if (!blogData.title || !blogData.description) {
      alert('Please provide both title and description')
      return
    }

    // If generateImage is checked but no image uploaded, we'll generate it
    // If generateImage is NOT checked, we need an uploaded image
    if (!blogData.generateImage && !blogData.uploadedImage) {
      alert('Please either check "Generate image with AI" or upload an image')
      return
    }

    setGenerating(true)
    setProgress(0)
    setCurrentStep('')
    setLogs([])
    setShowProgressModal(true)
    setCreatedPost(null)

    try {
      const formData = new FormData()
      formData.append('title', blogData.title)
      formData.append('description', blogData.description)
      formData.append('generateImage', blogData.generateImage.toString())
      formData.append('categoryId', blogData.categoryId)
      formData.append('tags', JSON.stringify(blogData.tags))

      // Only append image if not generating with AI
      if (!blogData.generateImage && blogData.uploadedImage) {
        formData.append('image', blogData.uploadedImage)
      }

      const response = await fetch('/api/blog-builder/generate', {
        method: 'POST',
        body: formData
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to generate blog post')
      }

      // Handle streaming response
      const reader = response.body?.getReader()
      const decoder = new TextDecoder()

      if (!reader) {
        throw new Error('No response body')
      }

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        const chunk = decoder.decode(value)
        const lines = chunk.split('\n')

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6))
              
              if (data.type === 'progress') {
                setProgress(data.progress)
                setCurrentStep(data.step)
                if (data.message) {
                  setLogs(prev => [...prev, data.message])
                }
              } else if (data.type === 'complete') {
                setProgress(100)
                setCurrentStep('completed')
                setCreatedPost(data.post)
                setLogs(prev => [...prev, '✅ Blog post created successfully!'])
                
                // Reset form
                setBlogData({
                  title: '',
                  description: '',
                  generateImage: false,
                  uploadedImage: null,
                  categoryId: '',
                  tags: []
                })
                setTagsInput('')
                
                // Refresh posts list
                fetchExistingPosts()
                
                // Close modal after 3 seconds
                setTimeout(() => {
                  setShowProgressModal(false)
                  setGenerating(false)
                }, 3000)
                return
              } else if (data.type === 'error') {
                throw new Error(data.message)
              }
            } catch (parseError) {
              console.error('Error parsing SSE data:', parseError)
            }
          }
        }
      }
    } catch (error: any) {
      console.error('Generation error:', error)
      setLogs(prev => [...prev, `❌ Error: ${error.message}`])
      setCurrentStep('error')
    } finally {
      setGenerating(false)
    }
  }

  const handleDeletePost = async (postId: string) => {
    if (!confirm('Are you sure you want to delete this blog post? This action cannot be undone.')) {
      return
    }

    setDeletingPostId(postId)
    try {
      const response = await fetch(`/api/blog-builder/delete`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ postId })
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to delete post')
      }

      // Remove from list
      setExistingPosts(prev => prev.filter(post => post.id !== postId))
      alert('Blog post deleted successfully')
    } catch (error: any) {
      console.error('Delete error:', error)
      alert(`Error deleting post: ${error.message}`)
    } finally {
      setDeletingPostId(null)
    }
  }

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })
  }

  // Calculate token cost estimate for blog post
  const calculateBlogCost = () => {
    // GPT-4o-mini pricing: $0.15 per million input tokens, $0.60 per million output tokens
    const INPUT_COST_PER_MILLION = 0.15
    const OUTPUT_COST_PER_MILLION = 0.60
    
    // Estimate tokens for blog post generation
    // System prompt: ~500 tokens
    // User message (title + description): ~100-500 tokens depending on length
    const titleTokens = (blogData.title?.length || 0) / 4 // ~4 chars per token
    const descriptionTokens = (blogData.description?.length || 0) / 4
    const estimatedInputTokens = 500 + titleTokens + descriptionTokens
    
    // Output: Blog post content (max 2000 tokens as set in API)
    const estimatedOutputTokens = 2000
    
    // Calculate costs
    const inputCost = (estimatedInputTokens / 1_000_000) * INPUT_COST_PER_MILLION
    const outputCost = (estimatedOutputTokens / 1_000_000) * OUTPUT_COST_PER_MILLION
    
    // Image generation cost (DALL-E 3: $0.04 per image for 1024x1024)
    const DALL_E_COST_PER_IMAGE = 0.04
    const imageCost = blogData.generateImage ? DALL_E_COST_PER_IMAGE : 0
    
    const totalCost = inputCost + outputCost + imageCost
    
    return {
      inputTokens: Math.round(estimatedInputTokens),
      outputTokens: Math.round(estimatedOutputTokens),
      totalTokens: Math.round(estimatedInputTokens + estimatedOutputTokens),
      inputCost: inputCost,
      outputCost: outputCost,
      imageCost: imageCost,
      totalCost: totalCost
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-xl text-gray-600">Loading...</p>
        </div>
      </div>
    )
  }

  if (!adminUser) {
    return null
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white shadow">
        <div className="container mx-auto px-4 py-6">
          <div className="flex justify-between items-center">
            <div>
              <h1 className="text-8xl md:text-10xl font-bold text-gray-900 mb-2 title-black">Blog Builder</h1>
              <p className="text-xl text-gray-600">Create and manage blog posts</p>
            </div>
            <div className="flex gap-4">
              <button
                onClick={() => router.push('/admin-dashboard')}
                className="bg-gray-600 text-white px-6 py-3 rounded-lg hover:bg-gray-700 transition-colors"
              >
                Back to Dashboard
              </button>
              <button
                onClick={handleLogout}
                className="bg-red-600 text-white px-6 py-3 rounded-lg hover:bg-red-700 transition-colors"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Blog Post Form */}
          <div className="bg-white rounded-lg shadow-lg p-6">
            <h2 className="text-2xl font-bold text-gray-900 mb-6">Create New Blog Post</h2>
            
            <div className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Title *
                </label>
                <input
                  type="text"
                  value={blogData.title}
                  onChange={(e) => setBlogData({ ...blogData, title: e.target.value })}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="Enter blog post title"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Description *
                </label>
                <textarea
                  value={blogData.description}
                  onChange={(e) => setBlogData({ ...blogData, description: e.target.value })}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  rows={4}
                  placeholder="Enter a description of what the blog post should cover"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Category
                </label>
                <select
                  value={blogData.categoryId}
                  onChange={(e) => setBlogData({ ...blogData, categoryId: e.target.value })}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="">Select a category (optional)</option>
                  {categories.map(cat => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => {
                    setTagsInput(e.target.value)
                    // Parse tags in real-time but keep the raw input
                    const tags = e.target.value.split(',').map(t => t.trim()).filter(t => t)
                    setBlogData({ ...blogData, tags })
                  }}
                  onBlur={() => {
                    // Final parse on blur to clean up any trailing commas
                    const tags = tagsInput.split(',').map(t => t.trim()).filter(t => t)
                    setBlogData({ ...blogData, tags })
                    setTagsInput(tags.join(', '))
                  }}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="safety, osha, training"
                />
                {blogData.tags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {blogData.tags.map((tag, index) => (
                      <span
                        key={index}
                        className="px-2 py-1 bg-blue-100 text-blue-800 text-sm rounded-full"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t pt-6">
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Featured Image</h3>
                
                <div className="space-y-4">
                  <label className="flex items-center">
                    <input
                      type="checkbox"
                      checked={blogData.generateImage}
                      onChange={(e) => {
                        setBlogData({ 
                          ...blogData, 
                          generateImage: e.target.checked,
                          uploadedImage: e.target.checked ? null : blogData.uploadedImage
                        })
                      }}
                      className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                    />
                    <span className="ml-2 text-gray-700">Generate image with AI</span>
                  </label>

                  {!blogData.generateImage && (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Upload Image
                      </label>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageUpload}
                        className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      />
                      {blogData.uploadedImage && (
                        <p className="mt-2 text-sm text-gray-600">
                          Selected: {blogData.uploadedImage.name}
                        </p>
                      )}
                    </div>
                  )}

                  {blogData.generateImage && (
                    <p className="text-sm text-gray-500 italic">
                      An AI-generated image will be created based on the blog post title and description.
                    </p>
                  )}
                </div>
              </div>

              {/* Cost Estimate */}
              {(blogData.title || blogData.description) && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                  <h3 className="text-sm font-semibold text-blue-900 mb-3">Estimated Generation Cost</h3>
                  {(() => {
                    const costEstimate = calculateBlogCost()
                    return (
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between items-center">
                          <span className="text-gray-600">Input Tokens:</span>
                          <div className="text-right">
                            <span className="font-medium text-gray-900">{costEstimate.inputTokens.toLocaleString()}</span>
                            <div className="text-gray-500">${costEstimate.inputCost.toFixed(4)}</div>
                          </div>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-gray-600">Output Tokens:</span>
                          <div className="text-right">
                            <span className="font-medium text-gray-900">{costEstimate.outputTokens.toLocaleString()}</span>
                            <div className="text-gray-500">${costEstimate.outputCost.toFixed(4)}</div>
                          </div>
                        </div>
                        {costEstimate.imageCost > 0 && (
                          <div className="flex justify-between items-center">
                            <span className="text-gray-600">Image Generation:</span>
                            <div className="text-right">
                              <span className="font-medium text-gray-900">1 image</span>
                              <div className="text-gray-500">${costEstimate.imageCost.toFixed(2)}</div>
                            </div>
                          </div>
                        )}
                        <div className="border-t border-blue-200 pt-2 mt-2">
                          <div className="flex justify-between items-center">
                            <span className="text-sm font-semibold text-blue-900">Total Estimated Cost:</span>
                            <span className="text-lg font-bold text-blue-600">${costEstimate.totalCost.toFixed(2)}</span>
                          </div>
                        </div>
                        <p className="text-xs text-gray-500 mt-2">
                          {blogData.generateImage 
                            ? 'Includes AI-generated image (DALL-E 3)'
                            : blogData.uploadedImage 
                            ? 'Using uploaded image (no AI image cost)'
                            : 'No image will be included'}
                        </p>
                      </div>
                    )
                  })()}
                </div>
              )}

              <button
                onClick={handleGenerate}
                disabled={generating || !blogData.title || !blogData.description}
                className="w-full bg-blue-600 text-white py-3 px-6 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-semibold"
              >
                {generating ? 'Generating...' : 'Generate Blog Post'}
              </button>
            </div>
          </div>

          {/* Existing Posts */}
          <div className="bg-white rounded-lg shadow-lg p-6">
            <h2 className="text-2xl font-bold text-gray-900 mb-6">Existing Blog Posts</h2>
            
            {loadingPosts ? (
              <div className="text-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
                <p className="mt-2 text-gray-600">Loading posts...</p>
              </div>
            ) : existingPosts.length === 0 ? (
              <p className="text-gray-500 text-center py-8">No blog posts yet</p>
            ) : (
              <div className="space-y-4 max-h-[600px] overflow-y-auto">
                {existingPosts.map((post) => (
                  <div key={post.id} className="border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <h3 className="font-semibold text-gray-900 mb-1">{post.title}</h3>
                        <div className="flex items-center gap-4 text-sm text-gray-500 mb-2">
                          <span>Status: {post.status}</span>
                          {post.published_at && (
                            <span>Published: {formatDate(post.published_at)}</span>
                          )}
                        </div>
                        {post.featured_image_url && (
                          <img 
                            src={post.featured_image_url} 
                            alt={post.title}
                            className="w-full h-32 object-cover rounded mt-2"
                          />
                        )}
                      </div>
                      <button
                        onClick={() => handleDeletePost(post.id)}
                        disabled={deletingPostId === post.id}
                        className="ml-4 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                      >
                        {deletingPostId === post.id ? 'Deleting...' : 'Delete'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Progress Modal */}
      {showProgressModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-2xl w-full mx-4 max-h-[80vh] overflow-y-auto">
            <h3 className="text-2xl font-bold text-gray-900 mb-4">Generating Blog Post</h3>
            
            {currentStep && (
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-gray-700">{currentStep}</span>
                  <span className="text-sm font-medium text-gray-700">{progress}%</span>
                </div>
                <div className="w-full bg-gray-200 rounded-full h-2">
                  <div
                    className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                    style={{ width: `${progress}%` }}
                  ></div>
                </div>
              </div>
            )}

            <div className="space-y-2 mb-4">
              {logs.map((log, index) => (
                <p key={index} className="text-sm text-gray-700">{log}</p>
              ))}
            </div>

            {createdPost && (
              <div className="mt-4 p-4 bg-green-50 border border-green-200 rounded-lg">
                <p className="text-green-800 font-semibold mb-2">✅ Blog post created successfully!</p>
                <a
                  href={`/blog/${createdPost.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:underline"
                >
                  View post →
                </a>
              </div>
            )}

            <button
              onClick={() => {
                setShowProgressModal(false)
                setGenerating(false)
              }}
              className="mt-4 w-full bg-gray-600 text-white py-2 px-4 rounded-lg hover:bg-gray-700 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  )

  function handleLogout() {
    localStorage.removeItem('adminSession')
    router.push('/login')
  }
}

export default BlogBuilder

