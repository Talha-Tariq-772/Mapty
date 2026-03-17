'use strict';

const KM_PER_MI = 1.60934;
const M_PER_FT = 0.3048;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const STORAGE_KEYS = {
  workouts: 'workouts',
  config: 'maptyConfig',
};
const WORKOUT_MARKER_ICONS = {
  running: '&#127939;',
  cycling: '&#128692;',
};
const ROUTE_COLORS = {
  running: '#1ec88d',
  cycling: '#f4b940',
};
const UNIT_SYSTEMS = new Set(['metric', 'imperial']);

const normalizeRouteCoords = coords => {
  if (!Array.isArray(coords)) return [];

  if (coords.length === 2 && coords.every(value => Number.isFinite(value))) {
    return [[coords[0], coords[1]]];
  }

  return coords
    .map(coord => {
      if (!Array.isArray(coord) || coord.length !== 2) return null;
      const lat = Number(coord[0]);
      const lng = Number(coord[1]);
      return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
    })
    .filter(Boolean);
};

const calculateRouteDistanceKm = coords => {
  const routeCoords = normalizeRouteCoords(coords);
  if (routeCoords.length < 2) return 0;

  let totalMeters = 0;

  for (let i = 1; i < routeCoords.length; i += 1) {
    totalMeters += L.latLng(routeCoords[i - 1]).distanceTo(
      L.latLng(routeCoords[i])
    );
  }

  return totalMeters / 1000;
};

const getRouteMidpoint = coords => {
  const routeCoords = normalizeRouteCoords(coords);
  if (!routeCoords.length) return null;
  if (routeCoords.length === 1) return routeCoords[0];

  const segmentDistances = [];
  let totalMeters = 0;

  for (let i = 1; i < routeCoords.length; i += 1) {
    const segmentDistance = L.latLng(routeCoords[i - 1]).distanceTo(
      L.latLng(routeCoords[i])
    );
    segmentDistances.push(segmentDistance);
    totalMeters += segmentDistance;
  }

  const midpointMeters = totalMeters / 2;
  let cumulativeMeters = 0;

  for (let i = 1; i < routeCoords.length; i += 1) {
    const segmentDistance = segmentDistances[i - 1];

    if (midpointMeters <= cumulativeMeters + segmentDistance) {
      const [startLat, startLng] = routeCoords[i - 1];
      const [endLat, endLng] = routeCoords[i];
      const ratio =
        segmentDistance === 0
          ? 0
          : (midpointMeters - cumulativeMeters) / segmentDistance;

      return [
        startLat + (endLat - startLat) * ratio,
        startLng + (endLng - startLng) * ratio,
      ];
    }

    cumulativeMeters += segmentDistance;
  }

  return routeCoords[routeCoords.length - 1];
};

const form = document.querySelector('.form');
const containerWorkouts = document.querySelector('.workouts');
const inputType = document.querySelector('.form__input--type');
const inputDistance = document.querySelector('.form__input--distance');
const inputDuration = document.querySelector('.form__input--duration');
const inputCadence = document.querySelector('.form__input--cadence');
const inputElevation = document.querySelector('.form__input--elevation');
const formRouteHint = document.querySelector('.form__route-hint');
const btnRouteUndo = document.querySelector('.form__route-btn--undo');
const btnRouteClear = document.querySelector('.form__route-btn--clear');

const controlsSearch = document.querySelector('.controls__search');
const controlsFilterType = document.querySelector('.controls__filter-type');
const controlsSort = document.querySelector('.controls__sort');
const controlsDateFrom = document.querySelector('.controls__date--from');
const controlsDateTo = document.querySelector('.controls__date--to');
const controlsDistanceMin = document.querySelector('.controls__distance--min');
const controlsDistanceMax = document.querySelector('.controls__distance--max');
const btnUnits = document.querySelector('.btn--units');
const btnExport = document.querySelector('.btn--export');
const btnClear = document.querySelector('.btn--clear');
const btnFormCancel = document.querySelector('.form__cancel');
const importFile = document.querySelector('#import-file');
const workoutsEmpty = document.querySelector('.workouts__empty');

const statCount = document.querySelector('[data-stat="count"]');
const statDistance = document.querySelector('[data-stat="distance"]');
const statDuration = document.querySelector('[data-stat="duration"]');
const statSpeed = document.querySelector('[data-stat="speed"]');
const statWeekCount = document.querySelector('[data-stat="week-count"]');
const statWeekDistance = document.querySelector('[data-stat="week-distance"]');
const unitDistance = document.querySelectorAll('[data-unit="distance"]');
const unitSpeed = document.querySelector('[data-unit="speed"]');

class Workout {
  date;
  id;

  constructor(coords, distance, duration, { id, date } = {}) {
    this.date = date ? new Date(date) : new Date();
    this.id = id ?? (Date.now() + '').slice(-10);
    this.coords = normalizeRouteCoords(coords);
    this.distance = distance;
    this.duration = duration;
  }

  _setDescription() {
    this.description = `${this.type[0].toUpperCase()}${this.type.slice(1)} on ${
      MONTH_NAMES[this.date.getMonth()]
    } ${this.date.getDate()}`;
  }
}

class Running extends Workout {
  type = 'running';

  constructor(coords, distance, duration, cadence, options = {}) {
    super(coords, distance, duration, options);
    this.cadence = cadence;
    this.calcPace();
    this._setDescription();
  }

  calcPace() {
    this.pace = this.duration / this.distance;
    return this.pace;
  }
}

class Cycling extends Workout {
  type = 'cycling';

  constructor(coords, distance, duration, elevationGain, options = {}) {
    super(coords, distance, duration, options);
    this.elevationGain = elevationGain;
    this.calcSpeed();
    this._setDescription();
  }

  calcSpeed() {
    this.speed = this.distance / (this.duration / 60);
    return this.speed;
  }
}

class App {
  #map;
  #mapZoomLevel = 13;
  #mapEvent;
  #workouts = [];
  #unitSystem = 'metric';
  #sortBy = 'date-desc';
  #filters = {
    type: 'all',
    search: '',
    dateFrom: null,
    dateTo: null,
    distanceMin: null,
    distanceMax: null,
  };
  #editingId = null;
  #routeGroup;
  #markerGroup;
  #draftCoords = [];
  #draftPolyline;
  #draftStartMarker;
  #draftEndMarker;

  constructor() {
    inputDistance.readOnly = true;
    inputDistance.setAttribute('aria-readonly', 'true');

    this._getPosition();
    this._getLocalStorage();
    this._getConfig();
    this._updateUnitLabels();
    this._attachEventHandlers();
    this._setFormMode('create');
    this._updateFormFields();
    this._updateRouteHint();
    this._updateRouteButtons();
    this._renderWorkouts();
  }

  _attachEventHandlers() {
    form.addEventListener('submit', this._newWorkout.bind(this));
    inputType.addEventListener('change', this._updateFormFields.bind(this));
    containerWorkouts.addEventListener(
      'click',
      this._handleWorkoutClick.bind(this)
    );

    controlsSearch.addEventListener('input', this._applyFilters.bind(this));
    controlsFilterType.addEventListener('change', this._applyFilters.bind(this));
    controlsSort.addEventListener('change', this._setSort.bind(this));
    controlsDateFrom.addEventListener('change', this._applyFilters.bind(this));
    controlsDateTo.addEventListener('change', this._applyFilters.bind(this));
    controlsDistanceMin.addEventListener('input', this._applyFilters.bind(this));
    controlsDistanceMax.addEventListener('input', this._applyFilters.bind(this));

    btnUnits.addEventListener('click', this._toggleUnits.bind(this));
    btnExport.addEventListener('click', this._exportWorkouts.bind(this));
    btnClear.addEventListener('click', this._clearAll.bind(this));
    btnFormCancel.addEventListener('click', this._hideForm.bind(this));
    btnRouteUndo.addEventListener('click', this._undoRoutePoint.bind(this));
    btnRouteClear.addEventListener('click', this._clearDraftRoute.bind(this));
    importFile.addEventListener('change', this._importWorkouts.bind(this));
  }

  _getPosition() {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      this._loadMap.bind(this),
      () => {
        alert('Could not get your position');
      }
    );
  }

  _loadMap(position) {
    const { latitude, longitude } = position.coords;
    const coords = [latitude, longitude];

    this.#map = L.map('map').setView(coords, this.#mapZoomLevel);

    L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(this.#map);

    this.#routeGroup = L.layerGroup().addTo(this.#map);
    this.#markerGroup = L.layerGroup().addTo(this.#map);

    this.#map.on('click', this._handleMapClick.bind(this));

    this._renderMarkers(this.#workouts);
  }

  _handleMapClick(mapE) {
    this.#mapEvent = mapE;

    if (this.#editingId) return;

    if (form.classList.contains('hidden')) {
      this._setFormMode('create');
      form.classList.remove('hidden');
      this._updateFormFields();
    }

    this._addDraftPoint([mapE.latlng.lat, mapE.latlng.lng]);
    inputDuration.focus();
  }

  _hideForm() {
    this.#editingId = null;
    this._setFormMode('create');
    this._clearDraftRoute();
    this._clearFormInputs();
    form.classList.add('hidden');
    this._updateRouteHint();
    this._updateRouteButtons();
  }

  _clearFormInputs() {
    inputDistance.value = '';
    inputDuration.value = '';
    inputCadence.value = '';
    inputElevation.value = '';
    inputType.value = 'running';
    this._updateFormFields();
  }

  _updateFormFields() {
    const isRunning = inputType.value === 'running';

    this._setFormRowVisibility(
      inputElevation.closest('.form__row'),
      inputElevation,
      !isRunning
    );

    this._setFormRowVisibility(
      inputCadence.closest('.form__row'),
      inputCadence,
      isRunning
    );

    if (this.#draftCoords.length) this._renderDraftRoute();
  }

  _newWorkout(e) {
    e.preventDefault();

    const validInputs = (...inputs) =>
      inputs.every(inp => Number.isFinite(inp));
    const allPositive = (...inputs) => inputs.every(inp => inp > 0);

    const existing = this.#editingId
      ? this.#workouts.find(work => work.id === this.#editingId)
      : null;
    const routeCoords = existing ? existing.coords : this.#draftCoords;

    if (!this.#editingId && routeCoords.length < 2) {
      alert('Add at least 2 points to your route before saving.');
      return;
    }

    const computedDistance =
      routeCoords.length > 1
        ? calculateRouteDistanceKm(routeCoords)
        : existing?.distance ?? 0;
    const duration = +inputDuration.value;
    const type = inputType.value;
    let workout;

    if (type === 'running') {
      const cadence = +inputCadence.value;

      if (
        !validInputs(computedDistance, duration, cadence) ||
        !allPositive(computedDistance, duration, cadence)
      ) {
        alert('Inputs have to be positive numbers!');
        return;
      }

      workout = this._buildWorkout({
        type,
        coords: routeCoords,
        distance: computedDistance,
        duration,
        cadence,
      });
    }

    if (type === 'cycling') {
      const elevationInput = +inputElevation.value;

      if (
        !validInputs(computedDistance, duration, elevationInput) ||
        !allPositive(computedDistance, duration)
      ) {
        alert('Inputs have to be positive numbers!');
        return;
      }

      workout = this._buildWorkout({
        type,
        coords: routeCoords,
        distance: computedDistance,
        duration,
        elevationGain: this._toMeters(elevationInput),
      });
    }

    if (!workout) return;

    if (this.#editingId) {
      this._replaceWorkout(workout);
      this.#editingId = null;
    } else {
      this.#workouts.push(workout);
    }

    this._resetFilters();
    this._hideForm();
    this._setLocalStorage();
    this._renderWorkouts();
  }

  _buildWorkout({ type, coords, distance, duration, cadence, elevationGain }) {
    const existing = this.#editingId
      ? this.#workouts.find(work => work.id === this.#editingId)
      : null;
    const options = existing ? { id: existing.id, date: existing.date } : {};

    if (type === 'running') {
      return new Running(coords, distance, duration, cadence, options);
    }

    return new Cycling(coords, distance, duration, elevationGain, options);
  }

  _replaceWorkout(updatedWorkout) {
    const index = this.#workouts.findIndex(
      work => work.id === updatedWorkout.id
    );
    if (index === -1) return;
    this.#workouts[index] = updatedWorkout;
  }

  _addDraftPoint(coord) {
    this.#draftCoords.push(coord);
    this._syncActiveDistanceInput();
    this._renderDraftRoute();
    this._updateRouteHint();
    this._updateRouteButtons();
  }

  _undoRoutePoint() {
    if (this.#editingId || !this.#draftCoords.length) return;

    this.#draftCoords.pop();

    if (!this.#draftCoords.length) {
      this._clearDraftLayers();
    } else {
      this._renderDraftRoute();
    }

    this._syncActiveDistanceInput();
    this._updateRouteHint();
    this._updateRouteButtons();
  }

  _clearDraftRoute() {
    if (this.#editingId) return;

    this.#draftCoords = [];
    this._clearDraftLayers();
    this._syncActiveDistanceInput();
    this._updateRouteHint();
    this._updateRouteButtons();
  }

  _clearDraftLayers() {
    if (this.#draftPolyline) {
      this.#draftPolyline.remove();
      this.#draftPolyline = null;
    }

    if (this.#draftStartMarker) {
      this.#draftStartMarker.remove();
      this.#draftStartMarker = null;
    }

    if (this.#draftEndMarker) {
      this.#draftEndMarker.remove();
      this.#draftEndMarker = null;
    }
  }

  _renderDraftRoute() {
    if (!this.#map) return;

    const routeCoords = normalizeRouteCoords(this.#draftCoords);
    if (!routeCoords.length) {
      this._clearDraftLayers();
      return;
    }

    const latlngs = routeCoords.map(coord => L.latLng(coord));
    const routeStyle = this._getRouteStyle(inputType.value, true);

    if (!this.#draftPolyline) {
      this.#draftPolyline = L.polyline(latlngs, routeStyle).addTo(this.#map);
    } else {
      this.#draftPolyline.setLatLngs(latlngs);
      this.#draftPolyline.setStyle(routeStyle);
    }

    if (!this.#draftStartMarker) {
      this.#draftStartMarker = L.marker(latlngs[0], {
        icon: this._createRoutePointIcon('start'),
      }).addTo(this.#map);
    } else {
      this.#draftStartMarker.setLatLng(latlngs[0]);
    }

    if (latlngs.length > 1) {
      const endLatLng = latlngs[latlngs.length - 1];
      if (!this.#draftEndMarker) {
        this.#draftEndMarker = L.marker(endLatLng, {
          icon: this._createRoutePointIcon('finish'),
        }).addTo(this.#map);
      } else {
        this.#draftEndMarker.setLatLng(endLatLng);
      }
    } else if (this.#draftEndMarker) {
      this.#draftEndMarker.remove();
      this.#draftEndMarker = null;
    }
  }

  _createMarkerIcon(type) {
    return L.divIcon({
      className: 'map-marker-wrapper',
      html: `
        <span class="map-marker map-marker--${type}">
          <span class="map-marker__emoji">${WORKOUT_MARKER_ICONS[type]}</span>
        </span>
      `,
      iconSize: [40, 40],
      iconAnchor: [20, 20],
      popupAnchor: [0, -20],
    });
  }

  _createRoutePointIcon(kind) {
    return L.divIcon({
      className: 'route-point-marker-wrapper',
      html: `<span class="route-point-marker route-point-marker--${kind}"></span>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
  }

  _getRouteStyle(type, isDraft = false) {
    return {
      color: ROUTE_COLORS[type],
      weight: 5,
      opacity: isDraft ? 0.85 : 0.92,
      lineCap: 'round',
      lineJoin: 'round',
      dashArray: isDraft ? '10 8' : null,
    };
  }

  _renderMarkers(workouts) {
    if (!this.#map || !this.#routeGroup || !this.#markerGroup) return;

    this.#routeGroup.clearLayers();
    this.#markerGroup.clearLayers();

    workouts.forEach(workout => {
      const routeCoords = normalizeRouteCoords(workout.coords);
      if (!routeCoords.length) return;

      const latlngs = routeCoords.map(coord => L.latLng(coord));
      const routeFocusPoint = getRouteMidpoint(routeCoords) ?? routeCoords[0];

      L.polyline(latlngs, this._getRouteStyle(workout.type)).addTo(
        this.#routeGroup
      );

      L.marker(latlngs[0], {
        icon: this._createRoutePointIcon('start'),
      }).addTo(this.#markerGroup);

      if (latlngs.length > 1) {
        L.marker(latlngs[latlngs.length - 1], {
          icon: this._createRoutePointIcon('finish'),
        }).addTo(this.#markerGroup);
      }

      const marker = L.marker(routeFocusPoint, {
        icon: this._createMarkerIcon(workout.type),
      }).bindPopup(
        L.popup({
          maxWidth: 280,
          minWidth: 180,
          autoClose: false,
          closeOnClick: false,
          className: `${workout.type}-popup`,
        })
      );

      marker.setPopupContent(this._getPopupContent(workout));
      this.#markerGroup.addLayer(marker);
    });

    this._renderDraftRoute();
  }

  _getPopupContent(workout) {
    const distance = this._formatNumber(
      this._distanceForDisplay(workout.distance),
      1
    );
    const duration = this._formatNumber(workout.duration, 0);
    const distanceUnit = this._isMetric() ? 'km' : 'mi';
    const speedUnit = this._isMetric() ? 'km/h' : 'mph';
    const paceUnit = this._isMetric() ? 'min/km' : 'min/mi';
    const title = `${
      workout.type[0].toUpperCase() + workout.type.slice(1)
    } • ${MONTH_NAMES[workout.date.getMonth()]} ${workout.date.getDate()}`;

    let secondaryLabel = 'Speed';
    let secondaryValue = '--';

    if (workout.type === 'running') {
      secondaryLabel = 'Pace';
      secondaryValue = `${this._formatNumber(
        this._paceForDisplay(workout.duration / workout.distance),
        1
      )} ${paceUnit}`;
    }

    if (workout.type === 'cycling') {
      secondaryValue = `${this._formatNumber(
        this._speedForDisplay(workout.distance / (workout.duration / 60)),
        1
      )} ${speedUnit}`;
    }

    return `
      <div class="map-popup">
        <div class="map-popup__title">${title}</div>
        <div class="map-popup__row">
          <span class="map-popup__label">Distance</span>
          <span class="map-popup__value">${distance} ${distanceUnit}</span>
        </div>
        <div class="map-popup__row">
          <span class="map-popup__label">Duration</span>
          <span class="map-popup__value">${duration} min</span>
        </div>
        <div class="map-popup__row">
          <span class="map-popup__label">${secondaryLabel}</span>
          <span class="map-popup__value">${secondaryValue}</span>
        </div>
      </div>
    `;
  }

  _renderWorkout(workout) {
    const distance = this._formatNumber(
      this._distanceForDisplay(workout.distance),
      1
    );
    const duration = this._formatNumber(workout.duration, 0);
    const distanceUnit = this._isMetric() ? 'km' : 'mi';
    const elevationUnit = this._isMetric() ? 'm' : 'ft';
    const speedUnit = this._isMetric() ? 'km/h' : 'mph';
    const paceUnit = this._isMetric() ? 'min/km' : 'min/mi';

    let html = `
      <article class="workout workout--${workout.type}" data-id="${workout.id}">
        <h2 class="workout__title">${workout.description}</h2>
        <div class="workout__details">
          <span class="workout__icon">${
            workout.type === 'running' ? 'RUN' : 'BIKE'
          }</span>
          <span class="workout__value">${distance}</span>
          <span class="workout__unit">${distanceUnit}</span>
        </div>
        <div class="workout__details">
          <span class="workout__icon">TIME</span>
          <span class="workout__value">${duration}</span>
          <span class="workout__unit">min</span>
        </div>
    `;

    if (workout.type === 'running') {
      const pace = workout.duration / workout.distance;
      const paceDisplay = this._formatNumber(this._paceForDisplay(pace), 1);

      html += `
        <div class="workout__details">
          <span class="workout__icon">PACE</span>
          <span class="workout__value">${paceDisplay}</span>
          <span class="workout__unit">${paceUnit}</span>
        </div>
        <div class="workout__details">
          <span class="workout__icon">CAD</span>
          <span class="workout__value">${workout.cadence}</span>
          <span class="workout__unit">spm</span>
        </div>
      `;
    }

    if (workout.type === 'cycling') {
      const speed = workout.distance / (workout.duration / 60);
      const speedDisplay = this._formatNumber(this._speedForDisplay(speed), 1);
      const elevationDisplay = this._formatNumber(
        this._elevationForDisplay(workout.elevationGain),
        0
      );

      html += `
        <div class="workout__details">
          <span class="workout__icon">SPD</span>
          <span class="workout__value">${speedDisplay}</span>
          <span class="workout__unit">${speedUnit}</span>
        </div>
        <div class="workout__details">
          <span class="workout__icon">ELEV</span>
          <span class="workout__value">${elevationDisplay}</span>
          <span class="workout__unit">${elevationUnit}</span>
        </div>
      `;
    }

    html += `
        <div class="workout__actions">
          <button class="workout__btn workout__btn--edit" type="button">
            Edit
          </button>
          <button class="workout__btn workout__btn--delete" type="button">
            Delete
          </button>
        </div>
      </article>
    `;

    containerWorkouts.insertAdjacentHTML('beforeend', html);
  }

  _renderWorkouts() {
    const visibleWorkouts = this._getVisibleWorkouts();

    this._clearWorkoutList();
    visibleWorkouts.forEach(workout => this._renderWorkout(workout));

    this._renderMarkers(this.#workouts);
    this._updateStats(visibleWorkouts);
    workoutsEmpty.classList.toggle('hidden', visibleWorkouts.length > 0);
  }

  _clearWorkoutList() {
    containerWorkouts.querySelectorAll('.workout').forEach(workout =>
      workout.remove()
    );
  }

  _handleWorkoutClick(e) {
    const workoutEl = e.target.closest('.workout');
    if (!workoutEl) return;

    const workout = this.#workouts.find(
      work => work.id === workoutEl.dataset.id
    );
    if (!workout) return;

    if (e.target.closest('.workout__btn--edit')) {
      this._startEdit(workout);
      return;
    }

    if (e.target.closest('.workout__btn--delete')) {
      this._deleteWorkout(workout);
      return;
    }

    this._moveToPopup(workout);
  }

  _startEdit(workout) {
    this._clearDraftRoute();
    this.#editingId = workout.id;
    this._setFormMode('edit');
    form.classList.remove('hidden');

    inputType.value = workout.type;
    this._updateFormFields();
    this._setDistanceInputValue(workout.distance);
    inputDuration.value = this._formatNumber(workout.duration, 0);

    if (workout.type === 'running') {
      inputCadence.value = workout.cadence;
      inputElevation.value = '';
    } else {
      inputElevation.value = this._formatNumber(
        this._elevationForDisplay(workout.elevationGain),
        0
      );
      inputCadence.value = '';
    }

    this._updateRouteHint();
    this._updateRouteButtons();
    inputDuration.focus();
  }

  _deleteWorkout(workout) {
    if (!confirm('Delete this workout?')) return;

    this.#workouts = this.#workouts.filter(work => work.id !== workout.id);

    this._setLocalStorage();
    this._renderWorkouts();
  }

  _moveToPopup(workout) {
    if (!this.#map) return;

    const routeCoords = normalizeRouteCoords(workout.coords);

    if (routeCoords.length > 1) {
      this.#map.fitBounds(L.latLngBounds(routeCoords), {
        animate: true,
        padding: [48, 48],
        maxZoom: 15,
      });
      return;
    }

    if (routeCoords.length === 1) {
      this.#map.setView(routeCoords[0], this.#mapZoomLevel, {
        animate: true,
        pan: {
          duration: 1,
        },
      });
    }
  }

  _applyFilters() {
    this.#filters = {
      type: controlsFilterType.value,
      search: controlsSearch.value.trim(),
      dateFrom: controlsDateFrom.value
        ? new Date(`${controlsDateFrom.value}T00:00:00`)
        : null,
      dateTo: controlsDateTo.value
        ? new Date(`${controlsDateTo.value}T23:59:59`)
        : null,
      distanceMin: this._distanceFilterValue(controlsDistanceMin.value),
      distanceMax: this._distanceFilterValue(controlsDistanceMax.value),
    };

    this._renderWorkouts();
  }

  _distanceFilterValue(value) {
    if (!value) return null;

    const number = Number(value);
    if (!Number.isFinite(number)) return null;

    return this._toKilometers(number);
  }

  _setSort(e) {
    this.#sortBy = e.target.value;
    this._renderWorkouts();
  }

  _getVisibleWorkouts() {
    const { type, search, dateFrom, dateTo, distanceMin, distanceMax } =
      this.#filters;
    const searchTerm = search.toLowerCase();

    const workouts = this.#workouts.filter(workout => {
      if (type !== 'all' && workout.type !== type) return false;
      if (searchTerm && !workout.description.toLowerCase().includes(searchTerm))
        return false;
      if (dateFrom && workout.date < dateFrom) return false;
      if (dateTo && workout.date > dateTo) return false;
      if (distanceMin !== null && workout.distance < distanceMin) return false;
      if (distanceMax !== null && workout.distance > distanceMax) return false;
      return true;
    });

    switch (this.#sortBy) {
      case 'date-asc':
        workouts.sort((a, b) => a.date - b.date);
        break;
      case 'date-desc':
        workouts.sort((a, b) => b.date - a.date);
        break;
      case 'distance-asc':
        workouts.sort((a, b) => a.distance - b.distance);
        break;
      case 'distance-desc':
        workouts.sort((a, b) => b.distance - a.distance);
        break;
      case 'duration-asc':
        workouts.sort((a, b) => a.duration - b.duration);
        break;
      case 'duration-desc':
        workouts.sort((a, b) => b.duration - a.duration);
        break;
      default:
        break;
    }

    return workouts;
  }

  _updateStats(workouts) {
    const count = workouts.length;
    const totalDistance = workouts.reduce(
      (sum, workout) => sum + workout.distance,
      0
    );
    const totalDuration = workouts.reduce(
      (sum, workout) => sum + workout.duration,
      0
    );

    const cycling = workouts.filter(workout => workout.type === 'cycling');
    const cyclingDistance = cycling.reduce(
      (sum, workout) => sum + workout.distance,
      0
    );
    const cyclingDuration = cycling.reduce(
      (sum, workout) => sum + workout.duration,
      0
    );
    const avgSpeed =
      cyclingDuration > 0 ? cyclingDistance / (cyclingDuration / 60) : null;

    const weekWorkouts = workouts.filter(
      workout => Date.now() - workout.date.getTime() <= WEEK_MS
    );
    const weekDistance = weekWorkouts.reduce(
      (sum, workout) => sum + workout.distance,
      0
    );

    statCount.textContent = count;
    statDistance.textContent = this._formatNumber(
      this._distanceForDisplay(totalDistance),
      1
    );
    statDuration.textContent = this._formatNumber(totalDuration, 0);
    statSpeed.textContent =
      avgSpeed === null
        ? '--'
        : this._formatNumber(this._speedForDisplay(avgSpeed), 1);
    statWeekCount.textContent = weekWorkouts.length;
    statWeekDistance.textContent = this._formatNumber(
      this._distanceForDisplay(weekDistance),
      1
    );
  }

  _toggleUnits() {
    const toSystem = this.#unitSystem === 'metric' ? 'imperial' : 'metric';

    const distanceConverter = value =>
      toSystem === 'metric' ? value * KM_PER_MI : value / KM_PER_MI;

    const elevationConverter = value =>
      toSystem === 'metric' ? value * M_PER_FT : value / M_PER_FT;

    this.#unitSystem = toSystem;
    this._updateUnitLabels();

    this._convertInputValue(controlsDistanceMin, distanceConverter, 1);
    this._convertInputValue(controlsDistanceMax, distanceConverter, 1);
    this._convertInputValue(inputElevation, elevationConverter, 0);
    this._syncActiveDistanceInput();
    this._updateRouteHint();

    this._setLocalStorage();
    this._applyFilters();
  }

  _convertInputValue(input, converter, decimals) {
    if (!input.value) return;

    const number = Number(input.value);
    if (!Number.isFinite(number)) return;

    input.value = this._formatNumber(converter(number), decimals);
  }

  _updateUnitLabels() {
    const isMetric = this._isMetric();

    btnUnits.textContent = isMetric ? 'Units: Metric' : 'Units: Imperial';

    unitDistance.forEach(unit => {
      unit.textContent = isMetric ? 'km' : 'mi';
    });
    unitSpeed.textContent = isMetric ? 'km/h' : 'mph';

    inputDistance.placeholder = isMetric ? 'km' : 'mi';
    inputElevation.placeholder = isMetric ? 'meters' : 'feet';

    controlsDistanceMin.placeholder = isMetric
      ? 'Min distance (km)'
      : 'Min distance (mi)';
    controlsDistanceMax.placeholder = isMetric
      ? 'Max distance (km)'
      : 'Max distance (mi)';
  }

  _formatNumber(value, decimals) {
    if (!Number.isFinite(value)) return '--';
    return Number(value).toFixed(decimals);
  }

  _isMetric() {
    return this.#unitSystem === 'metric';
  }

  _toKilometers(distance) {
    return this._isMetric() ? distance : distance * KM_PER_MI;
  }

  _toMeters(distance) {
    return this._isMetric() ? distance : distance * M_PER_FT;
  }

  _distanceForDisplay(distance) {
    return this._isMetric() ? distance : distance / KM_PER_MI;
  }

  _elevationForDisplay(distance) {
    return this._isMetric() ? distance : distance / M_PER_FT;
  }

  _speedForDisplay(speed) {
    return this._isMetric() ? speed : speed / KM_PER_MI;
  }

  _paceForDisplay(pace) {
    return this._isMetric() ? pace : pace * KM_PER_MI;
  }

  _setLocalStorage() {
    localStorage.setItem(STORAGE_KEYS.workouts, JSON.stringify(this.#workouts));
    localStorage.setItem(
      STORAGE_KEYS.config,
      JSON.stringify({ unitSystem: this.#unitSystem })
    );
  }

  _getLocalStorage() {
    const data = this._readStorageJSON(STORAGE_KEYS.workouts);

    if (!Array.isArray(data)) {
      if (data !== null) localStorage.removeItem(STORAGE_KEYS.workouts);
      return;
    }

    this.#workouts = data.map(App._hydrateWorkout).filter(Boolean);
  }

  _getConfig() {
    const config = this._readStorageJSON(STORAGE_KEYS.config);
    this._setUnitSystem(config?.unitSystem);
  }

  _clearAll() {
    if (!confirm('Clear all workouts?')) return;

    this.#workouts = [];
    localStorage.removeItem(STORAGE_KEYS.workouts);

    this._resetFilters();
    this._hideForm();
    this._renderWorkouts();
  }

  _exportWorkouts() {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      unitSystem: this.#unitSystem,
      workouts: this.#workouts,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = `mapty-workouts-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;

    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  _importWorkouts(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();

    reader.onload = () => {
      try {
        const payload = JSON.parse(reader.result);
        const workoutsData = Array.isArray(payload)
          ? payload
          : payload.workouts;

        if (!Array.isArray(workoutsData)) {
          throw new Error('Invalid workout file');
        }

        const imported = workoutsData.map(App._hydrateWorkout).filter(Boolean);

        if (!imported.length) throw new Error('No workouts found');

        const shouldReplace = confirm(
          'Replace existing workouts? Click Cancel to merge.'
        );

        if (shouldReplace) {
          this.#workouts = imported;
        } else {
          const existingIds = new Set(
            this.#workouts.map(workout => workout.id)
          );

          imported.forEach(workout => {
            if (!existingIds.has(workout.id)) this.#workouts.push(workout);
          });
        }

        this._setUnitSystem(payload?.unitSystem);
        this._updateUnitLabels();
        this._resetFilters();
        this._setLocalStorage();
        this._renderWorkouts();
      } catch (error) {
        alert('Import failed. Please use a valid Mapty export.');
      } finally {
        importFile.value = '';
      }
    };

    reader.readAsText(file);
  }

  static _hydrateWorkout(data) {
    if (!data || !data.type || !Number.isFinite(data.duration)) {
      return null;
    }

    const coords = normalizeRouteCoords(data.coords);
    if (!coords.length) return null;

    const distance = Number.isFinite(data.distance)
      ? data.distance
      : calculateRouteDistanceKm(coords);
    const options = { id: data.id, date: data.date };

    if (data.type === 'running' && Number.isFinite(data.cadence)) {
      return new Running(coords, distance, data.duration, data.cadence, options);
    }

    if (data.type === 'cycling' && Number.isFinite(data.elevationGain)) {
      return new Cycling(
        coords,
        distance,
        data.duration,
        data.elevationGain,
        options
      );
    }

    return null;
  }

  _readStorageJSON(key) {
    const value = localStorage.getItem(key);
    if (!value) return null;

    try {
      return JSON.parse(value);
    } catch {
      localStorage.removeItem(key);
      return null;
    }
  }

  _setUnitSystem(unitSystem) {
    if (UNIT_SYSTEMS.has(unitSystem)) {
      this.#unitSystem = unitSystem;
    }
  }

  _setFormMode(mode) {
    form.dataset.mode = mode === 'edit' ? 'edit' : 'create';
  }

  _setFormRowVisibility(row, input, visible) {
    if (!row || !input) return;

    row.classList.toggle('form__row--hidden', !visible);
    row.setAttribute('aria-hidden', String(!visible));
    input.disabled = !visible;
  }

  _setDistanceInputValue(distance) {
    inputDistance.value =
      distance === null
        ? ''
        : this._formatNumber(this._distanceForDisplay(distance), 1);
  }

  _syncActiveDistanceInput() {
    if (this.#editingId) {
      const workout = this.#workouts.find(work => work.id === this.#editingId);
      this._setDistanceInputValue(workout?.distance ?? null);
      return;
    }

    if (this.#draftCoords.length) {
      this._setDistanceInputValue(calculateRouteDistanceKm(this.#draftCoords));
      return;
    }

    this._setDistanceInputValue(null);
  }

  _updateRouteHint() {
    if (!formRouteHint) return;

    if (this.#editingId) {
      formRouteHint.textContent =
        'Route editing is locked for existing workouts. Update the workout details only.';
      return;
    }

    if (!this.#draftCoords.length) {
      formRouteHint.textContent =
        'Click the map to start a route. Add at least 2 points before saving.';
      return;
    }

    if (this.#draftCoords.length === 1) {
      formRouteHint.textContent =
        'Route started. Add at least one more point on the map.';
      return;
    }

    const distance = this._formatNumber(
      this._distanceForDisplay(calculateRouteDistanceKm(this.#draftCoords)),
      1
    );
    const unit = this._isMetric() ? 'km' : 'mi';

    formRouteHint.textContent = `${this.#draftCoords.length} route points • ${distance} ${unit}. Add more points or save the workout.`;
  }

  _updateRouteButtons() {
    const disabled = this.#editingId !== null || this.#draftCoords.length === 0;
    btnRouteUndo.disabled = disabled;
    btnRouteClear.disabled = disabled;
  }

  _resetFilters() {
    this.#filters = {
      type: 'all',
      search: '',
      dateFrom: null,
      dateTo: null,
      distanceMin: null,
      distanceMax: null,
    };

    controlsSearch.value = '';
    controlsFilterType.value = 'all';
    controlsSort.value = 'date-desc';
    controlsDateFrom.value = '';
    controlsDateTo.value = '';
    controlsDistanceMin.value = '';
    controlsDistanceMax.value = '';

    this.#sortBy = 'date-desc';
  }
}

const app = new App();
