import { useEffect, useEffectEvent, useRef, useState } from 'react'

type Camera =
  | 'starting'
  | 'denied'
  | 'unsupported'
  | 'failed'
  | { read: () => Promise<string | null> }

function cameraFailure(error: unknown) {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'unsupported'
  return 'failed'
}

export function useQrCamera(scanning: boolean, onCode: (token: string) => void) {
  const video = useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = useState<Camera>('starting')
  const report = useEffectEvent(onCode)

  useEffect(() => {
    const element = video.current
    if (!element || !navigator.mediaDevices?.getUserMedia) {
      setCamera('unsupported')
      return
    }
    let closed = false
    let stream: MediaStream | undefined
    let worker: Worker | undefined
    function stop() {
      worker?.terminate()
      for (const track of stream?.getTracks() ?? []) track.stop()
      if (element && element.srcObject === stream) element.srcObject = null
    }
    async function start(video: HTMLVideoElement) {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      if (closed) return stop()
      video.srcObject = stream
      await video.play()
      if (closed) return
      const { default: QrScanner } = await import('qr-scanner')
      // Uses BarcodeDetector when it supports QR, otherwise a worker shared across frames.
      const qrEngine = await QrScanner.createQrEngine()
      if (qrEngine instanceof Worker) worker = qrEngine
      if (closed) return stop()
      const canvas = document.createElement('canvas')
      setCamera({
        async read() {
          try {
            const result = await QrScanner.scanImage(video, { qrEngine, canvas })
            return result.data
          } catch (error) {
            // qr-scanner prefixes errors from BarcodeDetector, including an empty frame.
            const empty = QrScanner.NO_QR_CODE_FOUND
            if (error === empty || error === `Scanner error: ${empty}`) return null
            stop()
            throw error
          }
        },
      })
    }
    start(element).catch((error: unknown) => {
      stop()
      if (!closed) setCamera(cameraFailure(error))
    })
    return () => {
      closed = true
      stop()
    }
  }, [])

  useEffect(() => {
    if (!scanning || typeof camera === 'string') return
    const { read } = camera
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    async function frame() {
      try {
        const token = await read()
        if (cancelled) return
        if (token === null) timer = setTimeout(frame, 150)
        else report(token)
      } catch {
        if (!cancelled) setCamera('failed')
      }
    }
    void frame()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [camera, scanning])

  return { video, state: typeof camera === 'string' ? camera : ('on' as const) }
}
