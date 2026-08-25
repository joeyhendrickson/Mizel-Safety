export const COURSE_BUILDER_MAX_DURATION = 800

export type CourseBuilderSSEPayload = {
  type: string
  message?: string
  step?: string
  progress?: number
  timestamp?: string
  course?: unknown
  courseStructure?: unknown
  [key: string]: unknown
}

export function createSSEStream(
  run: (
    send: (payload: CourseBuilderSSEPayload) => Promise<void>,
    close: () => void
  ) => Promise<void>
): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      let clientConnected = true

      const close = () => {
        if (!clientConnected) return
        clientConnected = false
        try {
          controller.close()
        } catch {
          // Already closed
        }
      }

      const send = async (payload: CourseBuilderSSEPayload) => {
        if (!clientConnected) return
        const data =
          JSON.stringify({
            ...payload,
            timestamp: payload.timestamp ?? new Date().toISOString(),
          }) + '\n\n'
        try {
          controller.enqueue(new TextEncoder().encode(`data: ${data}`))
        } catch {
          clientConnected = false
        }
      }

      const sendProgress = async (step: string, progress: number, message: string) => {
        await send({ type: 'progress', step, progress, message })
        await new Promise((resolve) => setTimeout(resolve, 100))
      }

      void run(
        async (payload) => {
          if (payload.type === 'progress') {
            await sendProgress(payload.step || 'progress', payload.progress ?? 0, payload.message || '')
          } else {
            await send(payload)
          }
        },
        close
      ).catch(async (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        await send({
          type: 'error',
          message: `❌ Course creation failed: ${message}`,
          step: 'error',
          progress: 0,
        })
        close()
      })
    },
  })
}

export function sseResponse(stream: ReadableStream<Uint8Array>): Response {
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Cache-Control',
    },
  })
}
