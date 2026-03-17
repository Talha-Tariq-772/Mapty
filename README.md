# Mapty

Mapty is a map-based workout tracker built with HTML, CSS, vanilla JavaScript, and Leaflet.

This version keeps the original Mapty-style sidebar workflow, localStorage persistence, filters, sorting, edit/delete, import/export, and stats dashboard, but extends the mapping system with route-based workouts instead of single-point workouts.

## Stack

- HTML
- CSS
- Vanilla JavaScript
- Leaflet
- Browser APIs:
  - Geolocation
  - localStorage
  - FileReader
  - Blob / URL APIs

## What the App Does

The app lets you:

- create running and cycling workouts on a map
- build workouts from multiple route points
- calculate route distance automatically
- render saved routes, start markers, finish markers, and workout markers
- store workouts in localStorage
- edit and delete workouts
- filter and sort workouts
- switch between metric and imperial units
- export and import workout data
- view summary stats in the sidebar

## How the App Starts

When the page loads, the `App` class in [`script.js`](./script.js) is created immediately.

Startup flow:

1. Set the distance input to read-only because distance comes from the route.
2. Request the user's geolocation.
3. Load any saved workouts from `localStorage`.
4. Load the saved unit system configuration.
5. Attach all DOM event listeners.
6. Initialize the form state.
7. Render the current workouts list and stats.
8. Once geolocation succeeds, initialize the Leaflet map and redraw stored routes and markers.

## Main Features

### 1. Route-Based Workout Creation

Instead of saving a single clicked point, the app now supports route drafting:

1. Click the map to start a route.
2. Each additional map click adds another point.
3. A live draft polyline is drawn on the map.
4. Start and finish draft markers are shown.
5. Distance is computed automatically from the route.
6. Fill in workout details and save.

The distance field is read-only because route distance is calculated from the clicked coordinates.

### 2. Running and Cycling Workouts

The app supports two workout types:

- Running
  - duration
  - cadence
  - pace
- Cycling
  - duration
  - elevation gain
  - speed

Both types store:

- `id`
- `date`
- `coords`
- `distance`
- `duration`

### 3. Route Rendering

Each saved workout renders:

- a route polyline
- a start marker
- an end marker
- a workout marker placed near the route midpoint

Route colors:

- running: green
- cycling: yellow

### 4. Rich Popups

Workout popups show:

- workout type
- workout date
- distance
- duration
- pace for running
- speed for cycling

### 5. Sidebar Controls

The sidebar includes:

- search
- type filter
- date range filter
- min/max distance filter
- sort controls
- units toggle
- export
- import
- clear all

### 6. Stats Dashboard

The dashboard shows:

- workouts
- total distance
- total time
- average speed
- this week
- week distance

### 7. Persistence

All workouts are stored in browser localStorage.

On reload, the app:

- restores workouts
- rehydrates workout class instances
- redraws routes and markers
- restores unit preferences
- recalculates stats

## Real User Workflow

### Create a Route Workout

1. Click anywhere on the map.
2. The form opens and route creation begins.
3. Every additional click adds another coordinate to the draft route.
4. The app draws a dashed live route preview.
5. The route distance updates automatically in the form.
6. Choose `running` or `cycling`.
7. Enter duration.
8. Enter cadence for running or elevation gain for cycling.
9. Save the workout.

After saving:

- the workout is written to `localStorage`
- the route is redrawn as a permanent polyline
- start and finish markers appear
- a workout marker appears near the route midpoint
- the sidebar card appears immediately
- stats update immediately

### Edit a Workout

1. Click the `Edit` button on a workout card.
2. The form opens in edit mode.
3. You can update type-specific details and duration.
4. The route itself stays locked to avoid breaking saved geometry.
5. Save the updated workout.

### Delete a Workout

1. Click `Delete` on a workout card.
2. Confirm the browser dialog.
3. The card, route, and markers are removed.
4. `localStorage` is updated.

### Focus the Map on a Workout

Clicking a workout card fits the map to the full route bounds using Leaflet `fitBounds()`.

## Data Model

Saved workouts follow this general structure:

```js
{
  id: '1234567890',
  type: 'running',
  date: '2026-03-17T00:00:00.000Z',
  coords: [
    [31.5204, 74.3587],
    [31.5211, 74.3594],
    [31.5220, 74.3603]
  ],
  distance: 3.8,
  duration: 24,
  cadence: 170
}
```

Cycling workouts store `elevationGain` instead of `cadence`.

## Storage Format

The app stores two browser keys:

- `workouts`
  - array of saved workout objects
- `maptyConfig`
  - saved configuration such as the selected unit system

The app restores saved plain objects into real class instances through `App._hydrateWorkout()`, so methods like pace and speed calculations continue to work after reload.

## How Distance Is Calculated

Route distance is calculated using Leaflet's geographic distance API:

```js
L.latLng(coord1).distanceTo(L.latLng(coord2));
```

The app sums every route segment and converts the total from meters to kilometers for storage.

## Project Structure

- [`index.html`](./index.html)
  - app layout
  - sidebar
  - stats
  - form
  - workout list
  - map container
- [`style.css`](./style.css)
  - premium UI styling
  - responsive layout
  - sidebar scrolling
  - workout cards
  - form styles
  - Leaflet markers and popup styling
- [`script.js`](./script.js)
  - workout classes
  - map logic
  - route drafting logic
  - rendering
  - filtering / sorting
  - localStorage
  - import / export

## Core JavaScript Architecture

### `Workout`

Base model for all workouts.

Stores:

- `id`
- `date`
- `coords`
- `distance`
- `duration`

### `Running`

Extends `Workout`.

Adds:

- `cadence`
- `pace`

### `Cycling`

Extends `Workout`.

Adds:

- `elevationGain`
- `speed`

### `App`

Central controller for:

- geolocation
- map initialization
- route drafting
- form handling
- rendering workouts
- rendering markers and routes
- filters and sorting
- stats
- localStorage
- import/export

## Important App Methods

These are the main methods that drive the app:

- `_loadMap(position)`
  - creates the Leaflet map and base tile layer
- `_handleMapClick(mapE)`
  - starts or extends the draft route
- `_renderDraftRoute()`
  - draws the live route preview and draft start/end markers
- `_newWorkout(e)`
  - validates form input and creates a `Running` or `Cycling` instance
- `_renderWorkouts()`
  - redraws the sidebar list, map layers, empty state, and stats
- `_renderMarkers(workouts)`
  - draws permanent polylines, start markers, finish markers, and workout markers
- `_moveToPopup(workout)`
  - fits the map view to the workout route
- `_applyFilters()`
  - updates the active filter state and rerenders the sidebar
- `_toggleUnits()`
  - switches between metric and imperial display units
- `_setLocalStorage()`
  - writes workouts and config to browser storage
- `_importWorkouts(e)` / `_exportWorkouts()`
  - handles JSON backup and restore

## Map Rendering Details

Each saved workout creates multiple map elements:

- one permanent polyline for the route
- one start marker
- one finish marker if the route has more than one point
- one main workout marker with a running or cycling icon
- one popup containing workout details

This makes the map much more informative than the original single-point version.

## Sidebar Behavior

The sidebar is designed around the real app logic:

- filters and sort controls affect the visible workout list
- the stats panel updates from the currently visible workouts
- the form is used for both create and edit flows
- the empty state appears only when no workout cards are visible
- the sidebar itself scrolls vertically so content is not cut off

## Current Workflow

### Create a Workout

1. Click the map.
2. Keep clicking to define the route.
3. Watch the route preview and auto distance update.
4. Enter duration.
5. Enter cadence or elevation gain depending on workout type.
6. Click `Save workout`.

### Edit a Workout

1. Click `Edit` on a workout card.
2. Update workout details.
3. Save changes.

Note:

- route geometry is currently preserved during edit
- route points are not edited point-by-point after save

### Delete a Workout

1. Click `Delete`.
2. Confirm deletion.

### Focus a Workout on the Map

Click a workout card to fit the map bounds to the entire route.

## Units

The app supports:

- metric
- imperial

Display units change for:

- distance
- speed
- filter inputs
- route distance preview

Internally, data is stored in metric units for consistency.

## Marker and Route Styling

The project uses custom Leaflet `divIcon` markers instead of the default pin.

- running marker
  - green circular marker with runner icon
- cycling marker
  - yellow circular marker with bike icon
- route lines
  - green for running
  - yellow/orange for cycling
- draft route
  - dashed version of the route color
- start and finish markers
  - smaller supporting markers for orientation

## Import / Export

### Export

Exports all workouts and the current unit system to a JSON file.

### Import

Imports a previously exported JSON file and lets you:

- replace existing workouts
- merge with existing workouts

## Running the Project

This project can be run with any simple local static server.

Example using Python:

```bash
python -m http.server 4173
```

Then open:

```text
http://127.0.0.1:4173/
```

## Notes and Limitations

- No backend is used.
- Data is stored only in the browser.
- Route editing after save is intentionally limited for stability.
- The app uses manually clicked route points, not real road routing.
- Leaflet assets are loaded from CDN.

## Why This Project Is Useful

This project is a good example of:

- object-oriented JavaScript
- stateful UI without frameworks
- map interaction with Leaflet
- localStorage persistence
- route drawing and geographic distance calculation
- structured sidebar filtering and stats

## File Guide

If you want to understand the project quickly, read the files in this order:

1. [`index.html`](./index.html)
   - see the page structure and selectors
2. [`script.js`](./script.js)
   - read constants, workout classes, then the `App` class
3. [`style.css`](./style.css)
   - review layout, form styles, workout cards, stats, and Leaflet overrides

## In Short

This project is a full frontend workout tracker that combines:

- map interaction
- route drawing
- automatic distance calculation
- local persistence
- editable workout records
- sidebar filtering and stats

It stays fully client-side, uses no framework, and is structured to remain readable and maintainable.

## Future Improvements

Possible next improvements:

- editable saved routes
- snapping routes to roads
- workout notes
- chart visualizations
- backend sync
- authentication
- toast notifications instead of `alert` / `confirm`
