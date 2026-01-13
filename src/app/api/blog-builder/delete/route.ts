import { NextRequest, NextResponse } from 'next/server'
import { supabase } from '@/lib/supabaseClient'

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json()
    const { postId } = body

    if (!postId) {
      return NextResponse.json(
        { error: 'Post ID is required' },
        { status: 400 }
      )
    }

    // First, get the post to check for featured image
    const { data: post, error: fetchError } = await supabase
      .from('blog_posts')
      .select('id, featured_image_url')
      .eq('id', postId)
      .single()

    if (fetchError || !post) {
      return NextResponse.json(
        { error: 'Blog post not found' },
        { status: 404 }
      )
    }

    // Delete the featured image from storage if it exists and is in our storage
    if (post.featured_image_url) {
      try {
        // Extract file path from URL if it's from our storage
        const url = new URL(post.featured_image_url)
        if (url.hostname.includes('supabase') || url.pathname.includes('blog-images')) {
          // Extract path from URL
          const pathMatch = url.pathname.match(/blog-images\/(.+)/)
          if (pathMatch) {
            const filePath = `blog-images/${pathMatch[1]}`
            await supabase.storage
              .from('blog-images')
              .remove([filePath])
          }
        }
      } catch (imageError) {
        // Continue with deletion even if image deletion fails
        console.error('Error deleting image:', imageError)
      }
    }

    // Delete the blog post
    const { error: deleteError } = await supabase
      .from('blog_posts')
      .delete()
      .eq('id', postId)

    if (deleteError) {
      console.error('Delete error:', deleteError)
      return NextResponse.json(
        { error: `Failed to delete blog post: ${deleteError.message}` },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Blog post deleted successfully'
    })

  } catch (error: any) {
    console.error('Delete blog post error:', error)
    return NextResponse.json(
      { error: error.message || 'An unexpected error occurred' },
      { status: 500 }
    )
  }
}

