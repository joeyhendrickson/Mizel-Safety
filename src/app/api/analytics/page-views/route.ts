import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

// Create a Supabase client with service role key for admin operations
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co'
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || 'placeholder_key'

// Only create the client if we have real credentials
const supabase = supabaseUrl !== 'https://placeholder.supabase.co' && supabaseServiceKey !== 'placeholder_key'
  ? createClient(supabaseUrl, supabaseServiceKey)
  : null

export async function GET(request: NextRequest) {
  try {
    // If we don't have a valid Supabase client, return an error
    if (!supabase) {
      return NextResponse.json(
        { success: false, error: 'Database connection not available' },
        { status: 503 }
      )
    }

    const { searchParams } = new URL(request.url);
    const days = parseInt(searchParams.get('days') || '30');
    const limit = parseInt(searchParams.get('limit') || '100');

    // Calculate date threshold
    const dateThreshold = new Date();
    dateThreshold.setDate(dateThreshold.getDate() - days);

    // Get page views with aggregations
    const { data: pageViews, error } = await supabase
      .from('page_views')
      .select('*')
      .gte('created_at', dateThreshold.toISOString())
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Error fetching page views:', error);
      return NextResponse.json({ 
        success: false,
        error: 'Failed to fetch page views',
        details: error.message 
      }, { status: 500 });
    }

    // Calculate statistics
    const totalViews = pageViews?.length || 0;
    
    // Group by page type
    const viewsByType: Record<string, number> = {};
    const viewsByUrl: Record<string, { count: number; lastViewed: string }> = {};
    
    pageViews?.forEach((view: any) => {
      const pageType = view.page_type || 'unknown';
      viewsByType[pageType] = (viewsByType[pageType] || 0) + 1;
      
      const url = view.page_url || 'unknown';
      if (!viewsByUrl[url]) {
        viewsByUrl[url] = { count: 0, lastViewed: view.created_at };
      }
      viewsByUrl[url].count += 1;
      if (new Date(view.created_at) > new Date(viewsByUrl[url].lastViewed)) {
        viewsByUrl[url].lastViewed = view.created_at;
      }
    });

    // Get unique sessions
    const uniqueSessions = new Set(pageViews?.map((v: any) => v.session_id).filter(Boolean) || []);
    
    // Get unique users
    const uniqueUsers = new Set(pageViews?.map((v: any) => v.user_id).filter(Boolean) || []);

    // Get views by day for the last N days
    const viewsByDay: Record<string, number> = {};
    pageViews?.forEach((view: any) => {
      const date = new Date(view.created_at).toISOString().split('T')[0];
      viewsByDay[date] = (viewsByDay[date] || 0) + 1;
    });

    // Calculate average time spent (if we track it - for now just placeholder)
    // This would require tracking when user leaves the page
    const avgTimeSpent = 0; // Placeholder

    return NextResponse.json({
      success: true,
      data: {
        pageViews: pageViews || [],
        statistics: {
          totalViews,
          uniqueSessions: uniqueSessions.size,
          uniqueUsers: uniqueUsers.size,
          viewsByType,
          viewsByUrl,
          viewsByDay,
          avgTimeSpent,
          timeRange: days
        }
      }
    });

  } catch (error) {
    console.error('Page views analytics error:', error);
    return NextResponse.json({ 
      success: false,
      error: 'Internal server error',
      details: error instanceof Error ? error.message : 'Unknown error'
    }, { status: 500 });
  }
}
