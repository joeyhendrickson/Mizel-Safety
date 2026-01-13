'use client'

import React, { useState, useEffect } from 'react'

interface PageView {
  id: string
  page_url: string
  page_title: string | null
  page_type: string | null
  session_id: string | null
  user_id: string | null
  referrer: string | null
  created_at: string
  ip_address: string | null
  user_agent: string | null
}

interface PageViewsStatistics {
  totalViews: number
  uniqueSessions: number
  uniqueUsers: number
  viewsByType: Record<string, number>
  viewsByUrl: Record<string, { count: number; lastViewed: string }>
  viewsByDay: Record<string, number>
  avgTimeSpent: number
  timeRange: number
}

interface PageViewsAnalyticsProps {
  className?: string
}

export default function PageViewsAnalytics({ className = '' }: PageViewsAnalyticsProps) {
  const [pageViews, setPageViews] = useState<PageView[]>([])
  const [statistics, setStatistics] = useState<PageViewsStatistics | null>(null)
  const [loading, setLoading] = useState(true)
  const [selectedView, setSelectedView] = useState<PageView | null>(null)
  const [showDetails, setShowDetails] = useState(false)
  const [timeRange, setTimeRange] = useState(30)
  const [filterType, setFilterType] = useState<string>('all')
  const [sortBy, setSortBy] = useState<'date' | 'url' | 'type'>('date')

  // Tooltip component
  const Tooltip = ({ children, content }: { children: React.ReactNode; content: string }) => {
    const [showTooltip, setShowTooltip] = useState(false)

    return (
      <div 
        className="relative"
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
      >
        {children}
        {showTooltip && (
          <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-gray-900 text-white text-sm rounded-lg shadow-lg z-50 max-w-xs">
            <div className="whitespace-pre-line">{content}</div>
            <div className="absolute top-full left-1/2 transform -translate-x-1/2 border-4 border-transparent border-t-gray-900"></div>
          </div>
        )}
      </div>
    )
  }

  useEffect(() => {
    fetchPageViewsAnalytics()
  }, [timeRange])

  const fetchPageViewsAnalytics = async () => {
    try {
      setLoading(true)
      const response = await fetch(`/api/analytics/page-views?days=${timeRange}&limit=500`)
      const data = await response.json()

      if (data.success) {
        setPageViews(data.data.pageViews)
        setStatistics(data.data.statistics)
      }
    } catch (error) {
      console.error('Error fetching page views analytics:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleViewDetails = (view: PageView) => {
    setSelectedView(view)
    setShowDetails(true)
  }

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
  }

  const formatDateShort = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    })
  }

  const getPageTypeColor = (type: string | null) => {
    const colors: Record<string, string> = {
      homepage: 'bg-blue-100 text-blue-800',
      course: 'bg-purple-100 text-purple-800',
      blog: 'bg-green-100 text-green-800',
      courses: 'bg-indigo-100 text-indigo-800',
      faq: 'bg-yellow-100 text-yellow-800',
      unknown: 'bg-gray-100 text-gray-800'
    }
    return colors[type || 'unknown'] || colors.unknown
  }

  const filteredViews = pageViews.filter(view => {
    if (filterType === 'all') return true
    return view.page_type === filterType
  })

  const sortedViews = [...filteredViews].sort((a, b) => {
    switch (sortBy) {
      case 'date':
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      case 'url':
        return (a.page_url || '').localeCompare(b.page_url || '')
      case 'type':
        return (a.page_type || '').localeCompare(b.page_type || '')
      default:
        return 0
    }
  })

  if (loading) {
    return (
      <div className={`bg-white rounded-lg shadow-md p-6 ${className}`}>
        <div className="animate-pulse">
          <div className="h-6 bg-gray-200 rounded w-1/4 mb-4"></div>
          <div className="space-y-3">
            <div className="h-4 bg-gray-200 rounded"></div>
            <div className="h-4 bg-gray-200 rounded w-5/6"></div>
            <div className="h-4 bg-gray-200 rounded w-4/6"></div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={`bg-white rounded-lg shadow-md p-6 ${className}`}>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Page Views Analytics</h2>
          <p className="text-gray-600 mt-1">Track page views, types, and user engagement</p>
        </div>
        <div className="flex items-center gap-4">
          <select
            value={timeRange}
            onChange={(e) => setTimeRange(parseInt(e.target.value))}
            className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
          <button
            onClick={fetchPageViewsAnalytics}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <Tooltip content="Total number of page views across all pages in the selected time period. This includes all unique page loads tracked by the analytics system.">
          <div className="bg-blue-50 p-4 rounded-lg cursor-help">
            <h3 className="text-sm font-medium text-blue-600">Total Page Views</h3>
            <p className="text-2xl font-bold text-blue-900">{statistics?.totalViews || 0}</p>
          </div>
        </Tooltip>
        <Tooltip content="Number of unique user sessions. A session represents a single visit to the website and may include multiple page views.">
          <div className="bg-green-50 p-4 rounded-lg cursor-help">
            <h3 className="text-sm font-medium text-green-600">Unique Sessions</h3>
            <p className="text-2xl font-bold text-green-900">{statistics?.uniqueSessions || 0}</p>
          </div>
        </Tooltip>
        <Tooltip content="Number of unique authenticated users who viewed pages. This count only includes users who were logged in during their visit.">
          <div className="bg-purple-50 p-4 rounded-lg cursor-help">
            <h3 className="text-sm font-medium text-purple-600">Unique Users</h3>
            <p className="text-2xl font-bold text-purple-900">{statistics?.uniqueUsers || 0}</p>
          </div>
        </Tooltip>
        <Tooltip content="Average time spent on pages (in seconds). This metric helps understand user engagement levels.">
          <div className="bg-yellow-50 p-4 rounded-lg cursor-help">
            <h3 className="text-sm font-medium text-yellow-600">Avg Time Spent</h3>
            <p className="text-2xl font-bold text-yellow-900">{statistics?.avgTimeSpent || 0}s</p>
          </div>
        </Tooltip>
      </div>

      {/* Page Type Breakdown */}
      {statistics && Object.keys(statistics.viewsByType).length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-semibold text-gray-900 mb-3">Views by Page Type</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {Object.entries(statistics.viewsByType)
              .sort(([, a], [, b]) => b - a)
              .map(([type, count]) => (
                <div key={type} className={`${getPageTypeColor(type)} p-3 rounded-lg`}>
                  <div className="text-sm font-medium capitalize">{type}</div>
                  <div className="text-xl font-bold">{count}</div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Filters and Sort */}
      <div className="flex flex-wrap items-center gap-4 mb-4">
        <div className="flex items-center gap-2">
          <label className="text-sm font-medium text-gray-700">Filter:</label>
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="px-3 py-1 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">All Types</option>
            {statistics && Object.keys(statistics.viewsByType).map(type => (
              <option key={type} value={type}>{type.charAt(0).toUpperCase() + type.slice(1)}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-sm font-medium text-gray-700">Sort by:</label>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'date' | 'url' | 'type')}
            className="px-3 py-1 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
          >
            <option value="date">Date</option>
            <option value="url">URL</option>
            <option value="type">Type</option>
          </select>
        </div>
      </div>

      {/* Page Views Table */}
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Page Type</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Page URL</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Referrer</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Session</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {sortedViews.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                  No page views found for the selected time period
                </td>
              </tr>
            ) : (
              sortedViews.map((view) => (
                <tr key={view.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-900">
                    {formatDateShort(view.created_at)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`px-2 py-1 text-xs font-medium rounded-full ${getPageTypeColor(view.page_type)}`}>
                      {view.page_type || 'unknown'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-900">
                    <div className="max-w-xs truncate" title={view.page_url}>
                      {view.page_url}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-500">
                    <div className="max-w-xs truncate" title={view.referrer || 'Direct'}>
                      {view.referrer || 'Direct'}
                    </div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-500">
                    {view.session_id ? view.session_id.substring(0, 8) + '...' : 'N/A'}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm font-medium">
                    <button
                      onClick={() => handleViewDetails(view)}
                      className="text-blue-600 hover:text-blue-900"
                    >
                      View Details
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Details Modal */}
      {showDetails && selectedView && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-2xl font-bold text-gray-900">Page View Details</h3>
                <button
                  onClick={() => setShowDetails(false)}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Page URL</label>
                  <p className="mt-1 text-sm text-gray-900 break-all">{selectedView.page_url}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Page Title</label>
                  <p className="mt-1 text-sm text-gray-900">{selectedView.page_title || 'N/A'}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Page Type</label>
                  <p className="mt-1">
                    <span className={`px-2 py-1 text-xs font-medium rounded-full ${getPageTypeColor(selectedView.page_type)}`}>
                      {selectedView.page_type || 'unknown'}
                    </span>
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Referrer</label>
                  <p className="mt-1 text-sm text-gray-900 break-all">{selectedView.referrer || 'Direct (no referrer)'}</p>
                  {selectedView.referrer && (
                    <p className="mt-1 text-xs text-gray-500">
                      {selectedView.referrer.startsWith('http') ? 'External link clicked' : 'Internal navigation'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Timestamp</label>
                  <p className="mt-1 text-sm text-gray-900">{formatDate(selectedView.created_at)}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Session ID</label>
                  <p className="mt-1 text-sm text-gray-900 font-mono">{selectedView.session_id || 'N/A'}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">User ID</label>
                  <p className="mt-1 text-sm text-gray-900 font-mono">{selectedView.user_id || 'Anonymous'}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">IP Address</label>
                  <p className="mt-1 text-sm text-gray-900 font-mono">{selectedView.ip_address || 'N/A'}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">User Agent</label>
                  <p className="mt-1 text-sm text-gray-500 break-all">{selectedView.user_agent || 'N/A'}</p>
                </div>
              </div>

              <div className="mt-6 flex justify-end">
                <button
                  onClick={() => setShowDetails(false)}
                  className="px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
