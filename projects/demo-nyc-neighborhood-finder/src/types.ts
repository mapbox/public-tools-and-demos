export const NEIGHBORHOOD_COLORS = [
  '#ef4444', // red
  '#3b82f6', // blue
  '#22c55e', // green
  '#f97316', // orange
  '#a855f7', // purple
  '#ec4899', // pink
  '#14b8a6', // teal
  '#ca8a04', // amber
]

export const ROUTE_COLORS: Record<string, string> = {
  'mapbox/driving-traffic': '#2563eb',
  'mapbox/driving': '#2563eb',
  'mapbox/cycling': '#2e9e4f',
  'mapbox/walking': '#8b5cf6'
}

export type RecommendedNeighborhood = {
  name: string
  borough: string
  reason: string
  color: string
  // Enriched from GeoJSON after matching
  summary?: string
  wikipedia_url?: string
  slug?: string
}

// Raw shape from GeoJSON properties
export type NeighborhoodFeatureProps = {
  name: string
  borough: string
  summary?: string
  wikipedia_url?: string
  slug?: string
  color: number
  kind: string
}

export type RouteLine = {
  id: string                  // toolCallId, a stable key
  profile: string             // e.g. 'mapbox/cycling', for picking a color
  geometry: GeoJSON.LineString
  duration: number            // seconds
  distance: number            // meters
}
