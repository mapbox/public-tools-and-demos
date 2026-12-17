import { type RouteLine, ROUTE_COLORS } from '../types'
import ProfileIcon from './ProfileIcon'
import './RouteView.css'
// This component shows a small panel to the lower left of the map when routes are being rendered.
// It displays the route profile (with an icon), distance and duration of the route

const RouteView = ({ routes }: { routes: RouteLine[] }) => {
  if (routes.length > 0)
    return (
      <div className='route-view-panel'>
        {routes.map((r) => (
          <div className='route'>
            <ProfileIcon profile={r.profile} />
            <div
              style={{ backgroundColor: ROUTE_COLORS[r.profile] }}
              className='line-object'
            ></div>

            <div className='d-d'>
              <div>
                Duration: <span>{(r.duration / 60).toFixed()}</span>min
              </div>
              <div>
                Distance:<span>{(r.distance / 1609.34).toFixed(1)}</span>mi
              </div>
            </div>
          </div>
        ))}
      </div>
    )
}

export default RouteView
