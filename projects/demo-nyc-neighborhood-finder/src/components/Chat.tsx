import { useEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import type { UIMessage } from 'ai'
import type { RecommendedNeighborhood } from '../types'
import NeighborhoodCard from './NeighborhoodCard'
import './Chat.css'

function parseInput(input: unknown): Record<string, unknown> {
  if (typeof input === 'string') {
    try {
      return JSON.parse(input)
    } catch {
      return {}
    }
  }
  return (input ?? {}) as Record<string, unknown>
}

function fmtNum(v: unknown): string {
  const n = Number(v)
  return isNaN(n) ? '?' : n.toFixed(3)
}

function fmtCoord(v: unknown): string {
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v)
    } catch {
      /* ignore */
    }
  }
  if (Array.isArray(v) && v.length >= 2)
    return `(${fmtNum(v[0])}, ${fmtNum(v[1])})`
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>
    if ('longitude' in o && 'latitude' in o)
      return `(${fmtNum(o.longitude)}, ${fmtNum(o.latitude)})`
  }
  return ''
}

function formatToolCall(name: string, rawInput: unknown): string {
  const i = parseInput(rawInput)
  switch (name) {
    case 'search_and_geocode_tool':
      return `Searching for "${i.q}"${
        i.proximity ? ` near ${fmtCoord(i.proximity)}` : ''
      }`
    case 'category_search_tool': {
      const cat =
        typeof i.category === 'string' ? i.category : i.poi_category ?? '...'
      return `Searching category "${cat}"${
        i.proximity ? ` near ${fmtCoord(i.proximity)}` : ''
      }${i.bbox ? ' in bounding box' : ''}`
    }
    case 'reverse_geocode_tool':
      return `Reverse geocoding (${fmtNum(i.longitude)}, ${fmtNum(i.latitude)})`
    case 'ground_location_tool':
      return `Grounding location (${fmtNum(i.longitude)}, ${fmtNum(
        i.latitude
      )})${i.query ? ` — "${i.query}"` : ''}`
    case 'directions_tool': {
      const coords = Array.isArray(i.coordinates) ? i.coordinates : []
      return `Getting directions (${coords.length} waypoints) via ${
        i.routing_profile ?? 'driving'
      }`
    }
    case 'isochrone_tool': {
      const mins = Array.isArray(i.contours_minutes)
        ? i.contours_minutes.join(', ') + ' min'
        : ''
      return `Isochrone ${fmtCoord(i.coordinates)}${
        mins ? ` — ${mins}` : ''
      } by ${i.profile ?? 'driving'}`
    }
    case 'matrix_tool': {
      const coords = Array.isArray(i.coordinates) ? i.coordinates : []
      return `Travel time matrix for ${coords.length} locations`
    }
    case 'place_details_tool':
      return `Fetching place details`
    case 'static_map_image_tool':
      return `Rendering static map`
    default:
      return `Calling Mapbox ${name.replace(/_tool$/, '').replaceAll('_', ' ')}`
  }
}

const SHOW_NEIGHBORHOODS_PART = 'tool-show_neighborhoods'
const CLEAR_MAP_PART = 'tool-clear_map'

// show_neighborhoods is a static tool (tool-show_neighborhoods part); the Mapbox
// MCP tools are dynamic (dynamic-tool parts). Both get a line in the status log.
function isStatusPart(p: UIMessage['parts'][number]) {
  return (
    (p.type === 'dynamic-tool' && p.toolName !== 'show_neighborhoods') ||
    p.type === SHOW_NEIGHBORHOODS_PART ||
    p.type === CLEAR_MAP_PART
  )
}

type MessagePart = UIMessage['parts'][number]

type Segment =
  | { kind: 'text'; key: string; text: string }
  | { kind: 'status'; key: string; parts: MessagePart[] }

// Walk the parts in stream order so text and tool activity interleave the way
// they happened. Consecutive status parts share one status-log block.
function toSegments(parts: MessagePart[]): Segment[] {
  const segments: Segment[] = []
  parts.forEach((p, idx) => {
    if (p.type === 'text') {
      if (p.text)
        segments.push({ kind: 'text', key: `text-${idx}`, text: p.text })
    } else if (isStatusPart(p)) {
      const last = segments.at(-1)
      if (last?.kind === 'status') last.parts.push(p)
      else segments.push({ kind: 'status', key: `status-${idx}`, parts: [p] })
    }
  })
  return segments
}

function statusLabel(part: MessagePart): string | null {
  if (part.type === 'dynamic-tool')
    return formatToolCall(part.toolName, part.input)
  if (part.type === SHOW_NEIGHBORHOODS_PART) {
    return part.state === 'output-available'
      ? 'Added recommendations to the map'
      : 'Preparing recommendations…'
  }
  if (part.type === CLEAR_MAP_PART) {
    const target = (part as { input?: { target?: string } }).input?.target
    return target === 'all' || !target
      ? 'Cleared the map'
      : `Cleared ${target} from the map`
  }
  return null
}

function ThinkingDots() {
  return (
    <div className='chat-thinking'>
      <span className='chat-thinking-dot' />
      <span className='chat-thinking-dot' />
      <span className='chat-thinking-dot' />
    </div>
  )
}

type ChatProps = {
  messages: UIMessage[]
  neighborhoodsByMessageId: Map<string, RecommendedNeighborhood[]>
  input: string
  isLoading: boolean
  onInputChange: (value: string) => void
  onSubmit: (e: React.FormEvent) => void
  onNeighborhoodHoverEnter: (name: string) => void
  onNeighborhoodHoverLeave: () => void
  onNeighborhoodClick: (n: RecommendedNeighborhood) => void
}

export default function Chat({
  messages,
  neighborhoodsByMessageId,
  input,
  isLoading,
  onInputChange,
  onSubmit,
  onNeighborhoodHoverEnter,
  onNeighborhoodHoverLeave,
  onNeighborhoodClick
}: ChatProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickToBottomRef = useRef(true)

  // Runs when the user scrolls: are they near the bottom?
  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    if (distanceFromBottom < 10) stickToBottomRef.current = true
  }

  // Scrolling up with a wheel or trackpad: stop following right away
  const handleWheel = (e: React.WheelEvent) => {
    if (e.deltaY < 0) stickToBottomRef.current = false
  }

  // Touch drag on mobile: stop following, handleScroll turns it back on at the bottom
  const handleTouchMove = () => {
    stickToBottomRef.current = false
  }

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight // jump straight to the bottom, no animation
    }
  }, [messages])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [input])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (!input.trim() || isLoading) return
      onSubmit(e as unknown as React.FormEvent)
    }
  }

  return (
    <div className='chat-panel'>
      <div className='chat-header'>
        <h1>NYC Neighborhood Finder</h1>
      </div>

      <div
        className='chat-messages'
        ref={scrollRef}
        onScroll={handleScroll}
        onWheel={handleWheel}
        onTouchMove={handleTouchMove}
      >
        {messages.length === 0 && (
          <div className='chat-empty'>
            <p>
              Describe the vibe or requirements you're looking for in a
              neighborhood and I'll help you find the right fit.
            </p>
          </div>
        )}

        {messages.map((msg, i) => {
          const textPart = msg.parts.find((p) => p.type === 'text')
          const segments = msg.role === 'user' ? [] : toSegments(msg.parts)
          const isLastMessage = i === messages.length - 1

          return (
            <div
              key={msg.id}
              className={`chat-message chat-message--${msg.role}`}
            >
              {msg.role === 'user' ? (
                <div className='chat-bubble chat-bubble--user'>
                  {textPart?.type === 'text' ? textPart.text : ''}
                </div>
              ) : (
                <div className='chat-bubble chat-bubble--assistant'>
                  {/* Thinking dots */}
                  {isLoading && isLastMessage && segments.length === 0 && (
                    <ThinkingDots />
                  )}
                  {/* Text and tool status, in the order they streamed */}
                  {segments.map((seg) =>
                    seg.kind === 'text' ? (
                      <div key={seg.key} className='chat-markdown'>
                        <Markdown>{seg.text}</Markdown>
                      </div>
                    ) : (
                      <div key={seg.key} className='chat-status-log'>
                        {seg.parts.map((part) => {
                          const label = statusLabel(part)
                          if (label === null || !('toolCallId' in part))
                            return null
                          const isActive =
                            part.state !== 'output-available' &&
                            isLoading &&
                            isLastMessage
                          return (
                            <div
                              key={part.toolCallId}
                              className={`chat-status-entry ${
                                isActive
                                  ? 'chat-status-entry--active'
                                  : 'chat-status-entry--done'
                              }`}
                            >
                              {isActive ? (
                                <span className='chat-status-spinner' />
                              ) : (
                                <span className='chat-status-check'>✓</span>
                              )}
                              <span>{label}</span>
                            </div>
                          )
                        })}
                      </div>
                    )
                  )}
                  {/* Neighborhood cards */}
                  {neighborhoodsByMessageId.has(msg.id) && (
                    <div className='chat-cards'>
                      {neighborhoodsByMessageId.get(msg.id)!.map((n) => (
                        <NeighborhoodCard
                          key={n.name}
                          neighborhood={n}
                          onHoverEnter={onNeighborhoodHoverEnter}
                          onHoverLeave={onNeighborhoodHoverLeave}
                          onClick={onNeighborhoodClick}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
        {/* Waiting for the first chunk: no assistant message exists yet to hold the dots */}
        {isLoading && messages.at(-1)?.role === 'user' && (
          <div className='chat-message chat-message--assistant'>
            <div className='chat-bubble chat-bubble--assistant'>
              <ThinkingDots />
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form className='chat-input-form' onSubmit={onSubmit}>
        <textarea
          ref={textareaRef}
          className='chat-input'
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Describe the vibe or requirements you're looking for in a neighborhood"
          disabled={isLoading}
          rows={1}
          autoFocus
        />
        <button
          className='chat-submit'
          type='submit'
          disabled={!input.trim() || isLoading}
        >
          Send
        </button>
      </form>
    </div>
  )
}
