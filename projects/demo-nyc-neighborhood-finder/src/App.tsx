import { useState, useMemo, useEffect } from 'react'
import { useChat } from '@ai-sdk/react'
import Chat from './components/Chat'
import MapView from './components/MapView'
import NeighborhoodProfile from './components/NeighborhoodProfile'
import Toast from './components/Toast'
import { useNeighborhoodData } from './hooks/useNeighborhoodData'
import { NEIGHBORHOOD_COLORS } from './types'
import type { RecommendedNeighborhood, RouteLine } from './types'
import type { UIMessage } from 'ai'
import './App.css'

// Index of the last message where the agent called clear_map for this target
// (or for 'all'). The map only shows data from messages after it; -1 = never cleared.
function lastClearIndex(
  messages: UIMessage[],
  target: 'routes' | 'neighborhoods'
): number {
  return messages.findLastIndex((msg) =>
    msg.parts.some((p) => {
      if (p.type !== 'tool-clear_map') return false
      const cleared = (p as { input?: { target?: string } }).input?.target
      return cleared === target || cleared === 'all'
    })
  )
}

function App() {
  const [hoveredNeighborhood, setHoveredNeighborhood] = useState<string | null>(
    null
  )
  const [profileNeighborhood, setProfileNeighborhood] =
    useState<RecommendedNeighborhood | null>(null)
  const [errorDismissed, setErrorDismissed] = useState(false)
  const [input, setInput] = useState('')

  const {
    index: neighborhoodIndex,
    features: neighborhoodFeatures,
    getBounds
  } = useNeighborhoodData()
  const { messages, sendMessage, status, error, clearError } = useChat({
    experimental_throttle: 50
  })
  const isLoading = status === 'submitted' || status === 'streaming'

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!input.trim() || isLoading) return
    sendMessage({ text: input })
    setInput('')
  }

  useEffect(() => {
    if (error) setErrorDismissed(false)
  }, [error])

  // Surface show_neighborhoods calls that failed or landed in an unexpected state,
  // which otherwise get silently skipped by the enrichment logic below.
  useEffect(() => {
    for (const msg of messages) {
      if (msg.role !== 'assistant') continue
      for (const part of msg.parts) {
        if (part.type !== 'tool-show_neighborhoods') continue
        if (part.state === 'output-error') {
          console.warn(
            '[show_neighborhoods] tool call errored, will not render on map:',
            part
          )
        } else if (
          part.state !== 'input-available' &&
          part.state !== 'output-available' &&
          part.state !== 'input-streaming'
        ) {
          console.warn(
            '[show_neighborhoods] unexpected part state:',
            part.state,
            part
          )
        }
      }
    }
  }, [messages])

  // Enrich neighborhoods from show_neighborhoods tool invocations, keyed by message id for card display
  const { neighborhoodsByMessageId, recommendedNeighborhoods } = useMemo(() => {
    const byId = new Map<string, RecommendedNeighborhood[]>()
    const allSeen = new Map<string, RecommendedNeighborhood>()
    const onMap = new Map<string, RecommendedNeighborhood>() // only those after the last clear
    const clearIdx = lastClearIndex(messages, 'neighborhoods')
    let colorIdx = 0

    for (const [msgIdx, msg] of messages.entries()) {
      if (msg.role !== 'assistant') continue
      const invPart = msg.parts.find(
        (p) =>
          p.type === 'tool-show_neighborhoods' &&
          (p.state === 'input-available' || p.state === 'output-available')
      )
      if (!invPart || invPart.type !== 'tool-show_neighborhoods') continue
      const raw = invPart.input
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
      const rawNeighborhoods = (parsed as { neighborhoods: unknown })
        .neighborhoods
      const neighborhoods =
        typeof rawNeighborhoods === 'string'
          ? (JSON.parse(rawNeighborhoods) as {
              name: string
              borough: string
              reason?: string
              vibe?: string
            }[])
          : (rawNeighborhoods as {
              name: string
              borough: string
              reason?: string
              vibe?: string
            }[])
      if (!Array.isArray(neighborhoods)) continue

      const enriched = neighborhoods.map((n) => {
        if (allSeen.has(n.name)) return allSeen.get(n.name)!
        const props = neighborhoodIndex.get(n.name.toLowerCase())
        const color =
          NEIGHBORHOOD_COLORS[colorIdx++ % NEIGHBORHOOD_COLORS.length]
        const enrichedN: RecommendedNeighborhood = {
          ...n,
          color,
          reason:
            n.reason ??
            n.vibe ??
            ((n as Record<string, unknown>).description as string) ??
            '',
          summary: props?.summary,
          wikipedia_url: props?.wikipedia_url,
          slug: props?.slug
        }
        allSeen.set(n.name, enrichedN)
        return enrichedN
      })

      byId.set(msg.id, enriched)
      if (msgIdx > clearIdx) enriched.forEach((n) => onMap.set(n.name, n))
    }

    return {
      neighborhoodsByMessageId: byId, // chat cards keep their full history
      recommendedNeighborhoods: Array.from(onMap.values())
    }
  }, [messages, neighborhoodIndex])

  // Memoize routes
  const routes = useMemo<RouteLine[]>(() => {
    // 1. The most recent assistant message that called directions_tool
    const afterClear = messages.slice(lastClearIndex(messages, 'routes') + 1)
    const last = afterClear.findLast(
      (msg) =>
        msg.role === 'assistant' &&
        msg.parts.some(
          (p) => p.type === 'dynamic-tool' && p.toolName === 'directions_tool'
        )
    )
    if (!last) return []

    // 2. Turn each finished directions call in that message into a RouteLine
    const routes: RouteLine[] = []
    for (const part of last.parts) {
      if (part.type !== 'dynamic-tool') continue
      if (part.toolName !== 'directions_tool') continue
      if (part.state !== 'output-available') continue // skip running or failed calls

      // Dynamic tool parts are untyped (unknown), so describe the shape we expect
      const input = part.input as { routing_profile?: string }
      const output = part.output as {
        routes?: {
          geometry?: GeoJSON.LineString
          duration: number
          distance: number
        }[]
      }

      const route = output?.routes?.[0] // Directions returns its best route first
      if (!route?.geometry) continue // error, or oversized response with no line

      routes.push({
        id: part.toolCallId,
        profile: input?.routing_profile ?? 'mapbox/driving-traffic',
        geometry: route.geometry,
        duration: route.duration,
        distance: route.distance
      })
    }
    return routes
  }, [messages])

  // Only fit bounds to the most-recently-recommended set
  const boundsToFit = useMemo(() => {
    const last = messages
      .slice(lastClearIndex(messages, 'neighborhoods') + 1)
      .reverse()
      .find(
        (msg) =>
          msg.role === 'assistant' &&
          msg.parts.some((p) => p.type === 'tool-show_neighborhoods')
      )
    if (!last) return null
    const invPart = last.parts.find(
      (p) =>
        p.type === 'tool-show_neighborhoods' &&
        (p.state === 'input-available' || p.state === 'output-available')
    )
    if (
      !invPart ||
      invPart.type !== 'tool-show_neighborhoods' ||
      !invPart.input
    )
      return null
    const raw = invPart.input
    const parsed =
      typeof raw === 'string'
        ? JSON.parse(raw)
        : (raw as { neighborhoods: unknown })
    const rawNeighborhoods = (parsed as { neighborhoods: unknown })
      .neighborhoods
    const neighborhoods =
      typeof rawNeighborhoods === 'string'
        ? (JSON.parse(rawNeighborhoods) as { name: string }[])
        : (rawNeighborhoods as { name: string }[])
    if (!Array.isArray(neighborhoods)) return null
    return getBounds(neighborhoods.map((n) => n.name))
  }, [messages, getBounds])

  const handleMapNeighborhoodClick = (name: string) => {
    const found = recommendedNeighborhoods.find((n) => n.name === name)
    if (found) setProfileNeighborhood(found)
  }

  return (
    <div className='app-layout'>
      <Chat
        messages={messages}
        neighborhoodsByMessageId={neighborhoodsByMessageId}
        input={input}
        isLoading={isLoading}
        onInputChange={setInput}
        onSubmit={handleSubmit}
        onNeighborhoodHoverEnter={setHoveredNeighborhood}
        onNeighborhoodHoverLeave={() => setHoveredNeighborhood(null)}
        onNeighborhoodClick={setProfileNeighborhood}
      />
      <MapView
        recommendedNeighborhoods={recommendedNeighborhoods}
        hoveredNeighborhood={hoveredNeighborhood}
        boundsToFit={boundsToFit}
        geojsonFeatures={neighborhoodFeatures}
        onNeighborhoodClick={handleMapNeighborhoodClick}
        routes={routes}
      />
      {profileNeighborhood && (
        <NeighborhoodProfile
          neighborhood={profileNeighborhood}
          onClose={() => setProfileNeighborhood(null)}
        />
      )}
      {!errorDismissed && error && (
        <Toast
          message={error.message}
          onDismiss={() => {
            setErrorDismissed(true)
            clearError()
          }}
        />
      )}
    </div>
  )
}

export default App
