const API_BASE = "https://api.open-meteo.com/v1/forecast";
const GEOCODING_BASE = "https://geocoding-api.open-meteo.com/v1/search";
const REVERSE_GEOCODING_BASE = "https://api.bigdatacloud.net/data/reverse-geocode-client";
const LOCATION_CHANGE_THRESHOLD_METERS = 1000;
const $ = (selector) => document.querySelector(selector);

const elements = {
  app: $("#app"),
  hero: $("#hero-card"),
  notice: $("#notice"),
  searchForm: $("#search-form"),
  locationInput: $("#location-input"),
  locationButton: $("#location-button"),
  settingsWrap: $("#settings-wrap"),
  settingsToggle: $("#settings-toggle"),
  settingsMenu: $("#settings-menu"),
  themeOptions: [...document.querySelectorAll("[data-theme-choice]")],
  placeName: $("#place-name"),
  conditionShort: $("#condition-short"),
  conditionName: $("#condition-name"),
  temperature: $("#temperature"),
  feelsLike: $("#feels-like"),
  high: $("#high-temp"),
  low: $("#low-temp"),
  sunrise: $("#sunrise"),
  sunset: $("#sunset"),
  symbol: $("#weather-symbol"),
  humidity: $("#humidity"),
  humidityMeter: $("#humidity-meter"),
  wind: $("#wind"),
  windDirection: $("#wind-direction"),
  pressure: $("#pressure"),
  uvIndex: $("#uv-index"),
  uvLabel: $("#uv-label"),
  visibility: $("#visibility"),
  rainChance: $("#rain-chance"),
  rainMeter: $("#rain-meter"),
  hourly: $("#hourly-list"),
  daily: $("#daily-list"),
  chartTitle: $("#chart-title"),
  chartSummary: $("#chart-summary"),
  forecastChart: $("#forecast-chart"),
  chartModes: [...document.querySelectorAll("[data-chart-mode]")],
};

const weatherDescriptions = {
  0: ["Clear sky", "sun", "☀"],
  1: ["Mostly clear", "sun", "☀"],
  2: ["Partly cloudy", "cloud", "⛅"],
  3: ["Overcast", "cloud", "☁"],
  45: ["Foggy", "cloud", "〰"],
  48: ["Rime fog", "cloud", "〰"],
  51: ["Light drizzle", "rain", "🌦"],
  53: ["Drizzle", "rain", "🌦"],
  55: ["Heavy drizzle", "rain", "🌧"],
  56: ["Freezing drizzle", "snow", "🌧"],
  57: ["Freezing drizzle", "snow", "🌧"],
  61: ["Light rain", "rain", "🌧"],
  63: ["Rain", "rain", "🌧"],
  65: ["Heavy rain", "rain", "🌧"],
  66: ["Freezing rain", "snow", "🌧"],
  67: ["Heavy freezing rain", "snow", "🌧"],
  71: ["Light snow", "snow", "🌨"],
  73: ["Snow", "snow", "🌨"],
  75: ["Heavy snow", "snow", "❄"],
  77: ["Snow grains", "snow", "❄"],
  80: ["Light showers", "rain", "🌦"],
  81: ["Rain showers", "rain", "🌧"],
  82: ["Heavy showers", "rain", "🌧"],
  85: ["Snow showers", "snow", "🌨"],
  86: ["Heavy snow showers", "snow", "🌨"],
  95: ["Thunderstorm", "storm", "⛈"],
  96: ["Thunderstorm & hail", "storm", "⛈"],
  99: ["Thunderstorm & hail", "storm", "⛈"],
};

let soundEngine = null;
let pendingSoundCondition = null;
let refreshTimer = null;
let locationWatchId = null;
let lastTrackedCoordinates = null;
let weatherRequestId = 0;
let locationNameRequestId = 0;
let trackedPlaceName = "Finding nearby place…";
let chartMode = "temperature";
let forecastChartData = null;

function weatherForCode(code) {
  return weatherDescriptions[code] || ["Variable conditions", "cloud", "☁"];
}

function showNotice(message) {
  elements.notice.textContent = message;
  elements.notice.hidden = false;
}

function clearNotice() {
  elements.notice.hidden = true;
  elements.notice.textContent = "";
}

function setTheme(theme) {
  const selectedTheme = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = selectedTheme;
  document.querySelector('meta[name="theme-color"]').content = selectedTheme === "light" ? "#f2f4f8" : "#101523";
  elements.themeOptions.forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.themeChoice === selectedTheme));
  });
}

function formatClock(dateString, timeZone) {
  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone,
  }).format(new Date(dateString));
}

function formatHour(dateString, timeZone) {
  const date = new Date(dateString);
  return new Intl.DateTimeFormat("en", { hour: "numeric", timeZone }).format(date);
}

function localDayName(dateString, timeZone, today) {
  if (dateString === today) return "Today";
  return new Intl.DateTimeFormat("en", { weekday: "short", timeZone }).format(new Date(`${dateString}T12:00:00`));
}

function uvDescription(value) {
  if (value <= 2) return "Low";
  if (value <= 5) return "Moderate";
  if (value <= 7) return "High";
  if (value <= 10) return "Very high";
  return "Extreme";
}

function windDescription(degrees, speed) {
  if (speed < 1) return "Calm";
  const directions = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const direction = directions[Math.round(degrees / 45) % directions.length];
  return `${direction} · ${speed < 20 ? "Light breeze" : speed < 40 ? "Breezy" : "Strong winds"}`;
}

function forecastHourIndexes(data) {
  const nowIndex = Math.max(0, data.hourly.time.findIndex((time) => time >= data.current.time));
  return Array.from({ length: 24 }, (_, offset) => nowIndex + offset)
    .filter((index) => index < data.hourly.time.length);
}

function renderHourly(data) {
  const indexes = forecastHourIndexes(data);
  const nowIndex = indexes[0];
  elements.hourly.innerHTML = indexes.map((index) => {
    const [description, , icon] = weatherForCode(data.hourly.weather_code[index]);
    const rain = Math.round(data.hourly.precipitation_probability[index] || 0);
    const label = index === nowIndex ? "Now" : formatHour(data.hourly.time[index], data.timezone);
    return `<div class="hour-item" title="${description}">
      <span class="hour-time">${label}</span>
      <span class="hour-icon" aria-hidden="true">${icon}</span>
      <span class="hour-temp">${Math.round(data.hourly.temperature_2m[index])}°</span>
      <span class="hour-rain">${rain > 0 ? `${rain}% rain` : "&nbsp;"}</span>
    </div>`;
  }).join("");
}

function renderForecastChart(data) {
  const indexes = forecastHourIndexes(data);
  const isRainChart = chartMode === "rain";
  const points = indexes.map((index) => {
    const rawValue = isRainChart
      ? data.hourly.precipitation_probability[index]
      : data.hourly.temperature_2m[index];
    const value = isRainChart
      ? Math.max(0, Math.min(100, Number(rawValue || 0)))
      : Number(rawValue);
    return { index, value };
  }).filter((point) => Number.isFinite(point.value));

  if (!points.length) {
    elements.chartSummary.textContent = "Forecast graph unavailable.";
    elements.forecastChart.setAttribute("aria-label", "Forecast graph unavailable");
    elements.forecastChart.innerHTML = '<div class="hourly-loading">Graph data is unavailable.</div>';
    return;
  }

  const values = points.map((point) => point.value);
  const minValue = isRainChart ? 0 : Math.floor(Math.min(...values) - 1);
  const maxValue = isRainChart ? 100 : Math.ceil(Math.max(...values) + 1);
  const width = 360;
  const plot = { left: 36, right: 352, top: 17, bottom: 150 };
  const plotWidth = plot.right - plot.left;
  const plotHeight = plot.bottom - plot.top;
  const xFor = (position) => points.length === 1
    ? plot.left + plotWidth / 2
    : plot.left + position / (points.length - 1) * plotWidth;
  const yFor = (value) => plot.bottom - (value - minValue) / (maxValue - minValue) * plotHeight;
  const yTicks = isRainChart
    ? [100, 50, 0]
    : [maxValue, Math.round((maxValue + minValue) / 2), minValue];
  const grid = yTicks.map((tick) => {
    const y = yFor(tick);
    return `<g class="chart-tick">
      <line class="chart-grid" x1="${plot.left}" y1="${y}" x2="${plot.right}" y2="${y}"></line>
      <text class="chart-y-label" x="${plot.left - 10}" y="${y + 4}" text-anchor="end">${tick}${isRainChart ? "%" : "°"}</text>
    </g>`;
  }).join("");
  const tickPositions = [...new Set([
    0,
    Math.round((points.length - 1) / 4),
    Math.round((points.length - 1) / 2),
    Math.round((points.length - 1) * 3 / 4),
    points.length - 1,
  ])];
  const timeLabels = tickPositions.map((position) => {
    const point = points[position];
    const label = position === 0 ? "Now" : formatHour(data.hourly.time[point.index], data.timezone);
    return `<text class="chart-x-label" x="${xFor(position)}" y="179" text-anchor="middle">${label}</text>`;
  }).join("");
  const linePath = points.map((point, position) => {
    const command = position === 0 ? "M" : "L";
    return `${command} ${xFor(position).toFixed(1)} ${yFor(point.value).toFixed(1)}`;
  }).join(" ");
  const title = isRainChart ? "Hourly rain chance" : "Hourly temperature";
  let series;

  if (isRainChart) {
    const barWidth = Math.min(15, plotWidth / points.length * 0.58);
    series = points.map((point, position) => {
      const x = xFor(position) - barWidth / 2;
      const height = point.value / 100 * plotHeight;
      const time = formatHour(data.hourly.time[point.index], data.timezone);
      return `<rect class="chart-rain-bar" x="${x.toFixed(1)}" y="${(plot.bottom - height).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${height.toFixed(1)}" rx="3">
        <title>${time}: ${Math.round(point.value)}% rain chance</title>
      </rect>`;
    }).join("");
  } else {
    const areaPath = `${linePath} L ${xFor(points.length - 1).toFixed(1)} ${plot.bottom} L ${xFor(0).toFixed(1)} ${plot.bottom} Z`;
    series = `<path class="chart-temperature-area" d="${areaPath}"></path>
      <path class="chart-temperature-line" d="${linePath}"></path>
      ${points.map((point, position) => `<circle class="chart-temperature-point" cx="${xFor(position).toFixed(1)}" cy="${yFor(point.value).toFixed(1)}" r="3">
        <title>${formatHour(data.hourly.time[point.index], data.timezone)}: ${Math.round(point.value)}°</title>
      </circle>`).join("")}`;
  }

  elements.chartTitle.textContent = isRainChart ? "Rain chance" : "Temperature";
  if (isRainChart) {
    const peak = points.reduce((highest, point) => point.value > highest.value ? point : highest, points[0]);
    elements.chartSummary.textContent = peak.value > 0
      ? `Peak chance ${Math.round(peak.value)}% at ${formatHour(data.hourly.time[peak.index], data.timezone)}`
      : "No rain expected in the next 24 hours.";
  } else {
    const high = points.reduce((highest, point) => point.value > highest.value ? point : highest, points[0]);
    const low = points.reduce((lowest, point) => point.value < lowest.value ? point : lowest, points[0]);
    elements.chartSummary.textContent = `High ${Math.round(high.value)}° · Low ${Math.round(low.value)}°`;
  }

  elements.forecastChart.setAttribute("aria-label", `${title} over the next 24 hours`);
  elements.forecastChart.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${width} 194" role="presentation" focusable="false">
    ${grid}
    ${series}
    ${timeLabels}
  </svg>`;
}

function renderDaily(data) {
  const today = data.daily.time[0];
  elements.daily.innerHTML = data.daily.time.map((date, index) => {
    const [description, , icon] = weatherForCode(data.daily.weather_code[index]);
    const rain = Math.round(data.daily.precipitation_probability_max[index] || 0);
    return `<div class="day-row">
      <span class="day-name">${localDayName(date, data.timezone, today)}</span>
      <span class="day-icon" aria-label="${description}">${icon}</span>
      <span class="day-desc">${description}</span>
      <span class="day-rain">${rain > 0 ? `${rain}%` : ""}</span>
      <span class="day-temps"><strong>${Math.round(data.daily.temperature_2m_max[index])}°</strong><span>${Math.round(data.daily.temperature_2m_min[index])}°</span></span>
    </div>`;
  }).join("");
}

function renderWeather(data, place) {
  const current = data.current;
  const [description, condition, icon] = weatherForCode(current.weather_code);
  const temperature = current.temperature_2m;
  const visualCondition = condition === "sun" && temperature >= 35
    ? "hot"
    : condition;
  const displayDescription = condition === "snow"
    ? "Snowfall"
    : visualCondition === "hot"
      ? "Hot & sunny"
      : description;
  const displayIcon = condition === "snow" ? "❄" : icon;
  const currentHourIndex = Math.max(0, data.hourly.time.findIndex((time) => time >= current.time));
  const rain = Math.round(data.hourly.precipitation_probability[currentHourIndex] || 0);

  elements.hero.dataset.weather = visualCondition;
  elements.placeName.textContent = place;
  elements.conditionShort.textContent = displayDescription;
  elements.conditionName.textContent = displayDescription;
  elements.symbol.textContent = displayIcon;
  elements.temperature.textContent = Math.round(current.temperature_2m);
  elements.feelsLike.textContent = `${Math.round(current.apparent_temperature)}°`;
  elements.high.textContent = `${Math.round(data.daily.temperature_2m_max[0])}°`;
  elements.low.textContent = `${Math.round(data.daily.temperature_2m_min[0])}°`;
  elements.sunrise.textContent = formatClock(data.daily.sunrise[0], data.timezone);
  elements.sunset.textContent = formatClock(data.daily.sunset[0], data.timezone);
  elements.humidity.innerHTML = `${Math.round(current.relative_humidity_2m)}<small>%</small>`;
  elements.humidityMeter.style.width = `${Math.max(0, Math.min(100, current.relative_humidity_2m))}%`;
  elements.wind.innerHTML = `${Math.round(current.wind_speed_10m)}<small> km/h</small>`;
  elements.windDirection.textContent = windDescription(current.wind_direction_10m, current.wind_speed_10m);
  elements.pressure.innerHTML = `${Math.round(current.surface_pressure)}<small> hPa</small>`;
  $("#pressure-label").textContent = "Surface pressure";
  elements.uvIndex.textContent = Number(data.hourly.uv_index[currentHourIndex] || 0).toFixed(1);
  elements.uvLabel.textContent = uvDescription(Number(data.hourly.uv_index[currentHourIndex] || 0));
  elements.visibility.innerHTML = `${(current.visibility / 1000).toFixed(1)}<small> km</small>`;
  elements.rainChance.innerHTML = `${rain}<small>%</small>`;
  elements.rainMeter.style.width = `${rain}%`;
  forecastChartData = data;
  renderHourly(data);
  renderForecastChart(data);
  renderDaily(data);
  updateWeatherSound(visualCondition === "hot" ? "sun" : visualCondition);
}

async function loadWeather(latitude, longitude, place) {
  const requestId = ++weatherRequestId;
  clearNotice();
  elements.conditionName.textContent = "Refreshing forecast...";
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m,visibility",
    hourly: "temperature_2m,precipitation_probability,weather_code,uv_index",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "7",
  });
  try {
    const response = await fetch(`${API_BASE}?${params}`);
    if (!response.ok) throw new Error(`Weather service returned ${response.status}`);
    const data = await response.json();
    if (
      !data.current
      || !data.hourly
      || !data.daily
    ) {
      throw new Error("The weather service returned incomplete forecast data.");
    }
    if (requestId !== weatherRequestId) return;
    renderWeather(
      data,
      place === "Your location" ? trackedPlaceName : place,
    );
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = setInterval(() => loadWeather(latitude, longitude, place), 15 * 60 * 1000);
  } catch (error) {
    if (requestId !== weatherRequestId) return;
    elements.conditionName.textContent = "Forecast unavailable";
    showNotice(`Couldn't load weather for ${place}. ${error.message} Check your connection and try again.`);
  }
}

async function searchLocation(query) {
  locationNameRequestId++;
  clearNotice();
  const params = new URLSearchParams({ name: query, count: "1", language: "en", format: "json" });
  try {
    const response = await fetch(`${GEOCODING_BASE}?${params}`);
    if (!response.ok) throw new Error(`Location search returned ${response.status}`);
    const data = await response.json();
    if (!data.results || data.results.length === 0) {
      showNotice(`No places found for "${query}". Try another city name.`);
      return;
    }
    const place = data.results[0];
    const label = [place.name, place.admin1, place.country].filter((part, index, parts) => part && parts.indexOf(part) === index).join(", ");
    await loadWeather(place.latitude, place.longitude, label);
  } catch (error) {
    showNotice(`Couldn't search for that location. ${error.message} Check your connection and try again.`);
  }
}

async function lookupLocationName(latitude, longitude) {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    localityLanguage: "en",
  });
  const response = await fetch(`${REVERSE_GEOCODING_BASE}?${params}`);
  if (!response.ok) throw new Error(`Location name service returned ${response.status}`);

  const data = await response.json();
  const locality = data.locality || data.city || data.principalSubdivision;
  const name = [locality, data.principalSubdivision, data.countryName]
    .filter((part, index, parts) => part && parts.indexOf(part) === index)
    .join(", ");
  if (!name) throw new Error("The location name service returned no place name.");
  return name;
}

function distanceInMeters(first, second) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const firstLatitude = radians(first.latitude);
  const secondLatitude = radians(second.latitude);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(firstLatitude) * Math.cos(secondLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function updateWeatherFromPosition(position, force = false) {
  const coordinates = {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
  };
  if (!Number.isFinite(coordinates.latitude) || !Number.isFinite(coordinates.longitude)) return;
  if (!force && lastTrackedCoordinates
    && distanceInMeters(lastTrackedCoordinates, coordinates) < LOCATION_CHANGE_THRESHOLD_METERS) return;

  lastTrackedCoordinates = coordinates;
  const requestId = ++locationNameRequestId;
  trackedPlaceName = "Finding nearby place…";
  elements.placeName.textContent = trackedPlaceName;
  loadWeather(coordinates.latitude, coordinates.longitude, "Your location");
  lookupLocationName(coordinates.latitude, coordinates.longitude).then((placeName) => {
    if (requestId !== locationNameRequestId) return;
    trackedPlaceName = placeName;
    elements.placeName.textContent = placeName;
  }).catch((error) => {
    if (requestId !== locationNameRequestId) return;
    trackedPlaceName = "Location name unavailable";
    elements.placeName.textContent = trackedPlaceName;
    showNotice(`Weather is available, but the place name couldn't be loaded. ${error.message}`);
  });
}

function handleLocationError(error) {
  const message = error.code === error.PERMISSION_DENIED
    ? "Location permission was denied. Allow location access in your browser or search for a city."
    : error.code === error.POSITION_UNAVAILABLE
      ? "Your location is unavailable right now. Search for a city instead."
      : "Location detection timed out. Please try again or search for a city.";
  if (!lastTrackedCoordinates) {
    elements.placeName.textContent = "Location unavailable";
    elements.conditionName.textContent = "Search for a city or allow location access";
  }
  showNotice(message);
}

function startLocationTracking() {
  if (!navigator.geolocation) {
    elements.placeName.textContent = "Location unavailable";
    elements.conditionName.textContent = "Search for a city instead";
    showNotice("Your browser doesn't support location detection. Search for a city instead.");
    return;
  }
  if (locationWatchId !== null) return;

  locationWatchId = navigator.geolocation.watchPosition(
    (position) => updateWeatherFromPosition(position),
    (error) => {
      if (error.code === error.PERMISSION_DENIED && locationWatchId !== null) {
        navigator.geolocation.clearWatch(locationWatchId);
        locationWatchId = null;
      }
      handleLocationError(error);
    },
    { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
  );
}

function useCurrentLocation() {
  if (!navigator.geolocation) {
    showNotice("Your browser doesn't support location detection. Search for a city instead.");
    return;
  }
  clearNotice();
  elements.locationButton.disabled = true;
  elements.locationButton.querySelector("span").textContent = "Finding you...";
  navigator.geolocation.getCurrentPosition((position) => {
    updateWeatherFromPosition(position, true);
    elements.locationButton.disabled = false;
    elements.locationButton.querySelector("span").textContent = "Use my location";
  }, (error) => {
    handleLocationError(error);
    elements.locationButton.disabled = false;
    elements.locationButton.querySelector("span").textContent = "Use my location";
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    startLocationTracking();
    updateWeatherSound(elements.hero.dataset.weather);
  } else {
    if (locationWatchId !== null) {
      navigator.geolocation.clearWatch(locationWatchId);
      locationWatchId = null;
    }
    stopWeatherSound();
  }
});

class WeatherSound {
  constructor() {
    this.context = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.context.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.context.destination);
    this.nodes = [];
    this.condition = "sun";
    this.rainTimer = null;
    this.thunderTimer = null;
    this.snowTimer = null;
    this.createWind();
    this.update("sun");
  }

  createWind() {
    const bufferSize = this.context.sampleRate * 2;
    const buffer = this.context.createBuffer(1, bufferSize, this.context.sampleRate);
    const output = buffer.getChannelData(0);
    for (let index = 0; index < bufferSize; index++) output[index] = Math.random() * 2 - 1;
    const noise = this.context.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const filter = this.context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 900;
    const gain = this.context.createGain();
    gain.gain.value = 0;
    noise.connect(filter).connect(gain).connect(this.master);
    noise.start();
    this.noiseGain = gain;
    this.noiseFilter = filter;
    this.nodes.push(noise, filter, gain);
  }

  update(condition) {
    this.condition = condition;
    if (!this.context || this.context.state !== "running") return;
    const now = this.context.currentTime;
    const volume = condition === "rain" ? 0.22
      : condition === "storm" ? 0.27
        : condition === "snow" ? 0.24
          : 0;
    this.noiseGain.gain.cancelScheduledValues(now);
    this.noiseGain.gain.setTargetAtTime(volume, now, 0.8);
    const filterFrequency = condition === "rain" ? 3200 : condition === "snow" ? 850 : 2100;
    this.noiseFilter.frequency.setTargetAtTime(filterFrequency, now, 0.8);
    if (condition === "rain" || condition === "storm") this.scheduleRainDrops();
    else {
      clearTimeout(this.rainTimer);
      this.rainTimer = null;
    }
    if (condition === "storm") this.scheduleThunder();
    else {
      clearTimeout(this.thunderTimer);
      this.thunderTimer = null;
    }
    if (condition === "snow") this.scheduleSnowChime();
    else {
      clearTimeout(this.snowTimer);
      this.snowTimer = null;
    }
  }

  scheduleRainDrops() {
    if (!this.context || !["rain", "storm"].includes(this.condition) || this.rainTimer) return;
    const delay = this.condition === "storm" ? 90 + Math.random() * 200 : 180 + Math.random() * 420;
    this.rainTimer = setTimeout(() => {
      this.rainTimer = null;
      if (!this.context || !["rain", "storm"].includes(this.condition)) return;
      const now = this.context.currentTime;
      const duration = 0.12;
      const length = Math.floor(this.context.sampleRate * duration);
      const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
      const output = buffer.getChannelData(0);
      for (let index = 0; index < length; index++) {
        const fade = Math.pow(1 - index / length, 2);
        output[index] = (Math.random() * 2 - 1) * fade;
      }
      const source = this.context.createBufferSource();
      const filter = this.context.createBiquadFilter();
      const gain = this.context.createGain();
      source.buffer = buffer;
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(850 + Math.random() * 1900, now);
      filter.frequency.exponentialRampToValueAtTime(550, now + duration);
      filter.Q.value = 1.25;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12 + Math.random() * 0.07, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      source.connect(filter).connect(gain).connect(this.master);
      source.start(now);
      source.onended = () => {
        source.disconnect();
        filter.disconnect();
        gain.disconnect();
      };
      this.scheduleRainDrops();
    }, delay);
  }

  scheduleThunder() {
    if (!this.context || this.condition !== "storm" || this.thunderTimer) return;
    const delay = 2.5 + Math.random() * 3.5;
    this.thunderTimer = setTimeout(() => {
      this.thunderTimer = null;
      if (this.condition !== "storm" || !this.context) return;
      const now = this.context.currentTime;
      const duration = 2.4;
      const length = Math.floor(this.context.sampleRate * duration);
      const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
      const output = buffer.getChannelData(0);
      for (let index = 0; index < length; index++) {
        const progress = index / length;
        const attack = Math.min(1, progress / 0.025);
        const decay = Math.exp(-progress * 4.4);
        const rumble = 0.6 + 0.4 * Math.sin(progress * Math.PI * 7);
        output[index] = (Math.random() * 2 - 1) * attack * decay * rumble;
      }
      const source = this.context.createBufferSource();
      const rumbleFilter = this.context.createBiquadFilter();
      const rumbleGain = this.context.createGain();
      const crackFilter = this.context.createBiquadFilter();
      const crackGain = this.context.createGain();
      source.buffer = buffer;
      rumbleFilter.type = "lowpass";
      rumbleFilter.frequency.value = 320;
      rumbleGain.gain.value = 0.7;
      crackFilter.type = "bandpass";
      crackFilter.frequency.value = 950;
      crackFilter.Q.value = 0.8;
      crackGain.gain.setValueAtTime(0.72, now);
      crackGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      source.connect(rumbleFilter).connect(rumbleGain).connect(this.master);
      source.connect(crackFilter).connect(crackGain).connect(this.master);
      source.start(now);
      source.onended = () => {
        source.disconnect();
        rumbleFilter.disconnect();
        rumbleGain.disconnect();
        crackFilter.disconnect();
        crackGain.disconnect();
      };
      this.scheduleThunder();
    }, delay * 1000);
  }

  scheduleSnowChime() {
    if (!this.context || this.context.state !== "running" || this.condition !== "snow" || this.snowTimer) return;
    const delay = 4200 + Math.random() * 2400;
    this.snowTimer = setTimeout(() => {
      this.snowTimer = null;
      if (!this.context || this.context.state !== "running" || this.condition !== "snow") return;
      const now = this.context.currentTime;
      const duration = 1.8;
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      const frequency = 900 + Math.random() * 350;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, now);
      oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.72, now + duration);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      oscillator.connect(gain).connect(this.master);
      oscillator.start(now);
      oscillator.stop(now + duration);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
      this.scheduleSnowChime();
    }, delay);
  }

  stop() {
    clearTimeout(this.rainTimer);
    clearTimeout(this.thunderTimer);
    clearTimeout(this.snowTimer);
    this.nodes.forEach((node) => {
      try { node.stop(); } catch { /* Timer handles do not have a Web Audio stop state. */ }
      try { node.disconnect(); } catch { /* A stopped node may already be disconnected. */ }
    });
    this.nodes = [];
    this.context.close();
    this.context = null;
  }
}

const SOUND_GESTURE_NOTICE = "Tap anywhere once to allow this browser to play automatic weather sounds.";

function clearSoundNotice() {
  if (elements.notice.textContent === SOUND_GESTURE_NOTICE) clearNotice();
}

function stopWeatherSound() {
  pendingSoundCondition = null;
  if (soundEngine) {
    soundEngine.stop();
    soundEngine = null;
  }
  clearSoundNotice();
}

function resumeWeatherSound() {
  if (!pendingSoundCondition || !soundEngine) return;
  const condition = pendingSoundCondition;
  const engine = soundEngine;

  if (engine.context.state === "running") {
    pendingSoundCondition = null;
    engine.update(condition);
    clearSoundNotice();
    return;
  }

  showNotice(SOUND_GESTURE_NOTICE);
  engine.context.resume().then(() => {
    if (soundEngine !== engine || pendingSoundCondition !== condition || engine.context.state !== "running") return;
    pendingSoundCondition = null;
    engine.update(condition);
    clearSoundNotice();
  }).catch((error) => {
    if (soundEngine !== engine || pendingSoundCondition !== condition) return;
    if (error.name === "NotAllowedError") showNotice(SOUND_GESTURE_NOTICE);
    else showNotice(`Weather sound couldn't be started. ${error.message}`);
  });
}

function updateWeatherSound(condition) {
  if (!["rain", "storm", "snow"].includes(condition)) {
    stopWeatherSound();
    return;
  }

  pendingSoundCondition = condition;
  if (document.visibilityState !== "visible") return;

  try {
    if (!soundEngine) soundEngine = new WeatherSound();
    resumeWeatherSound();
  } catch (error) {
    pendingSoundCondition = null;
    soundEngine = null;
    showNotice(`Weather sound couldn't be started. ${error.message}`);
  }
}

document.addEventListener("pointerdown", resumeWeatherSound, { passive: true });
document.addEventListener("keydown", resumeWeatherSound);

elements.searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = elements.locationInput.value.trim();
  if (!query) {
    showNotice("Enter a city name to search.");
    elements.locationInput.focus();
    return;
  }
  searchLocation(query);
});

elements.locationButton.addEventListener("click", useCurrentLocation);

setTheme(localStorage.getItem("atmos-theme") || "dark");

elements.settingsToggle.addEventListener("click", () => {
  const isExpanded = elements.settingsToggle.getAttribute("aria-expanded") === "true";
  elements.settingsToggle.setAttribute("aria-expanded", String(!isExpanded));
  elements.settingsMenu.hidden = isExpanded;
});

elements.themeOptions.forEach((button) => {
  button.addEventListener("click", () => {
    setTheme(button.dataset.themeChoice);
    localStorage.setItem("atmos-theme", button.dataset.themeChoice);
  });
});

elements.chartModes.forEach((button) => {
  button.addEventListener("click", () => {
    chartMode = button.dataset.chartMode;
    elements.chartModes.forEach((modeButton) => {
      modeButton.setAttribute("aria-pressed", String(modeButton === button));
    });
    if (forecastChartData) renderForecastChart(forecastChartData);
  });
});

document.addEventListener("click", (event) => {
  if (!elements.settingsWrap.contains(event.target)) {
    elements.settingsToggle.setAttribute("aria-expanded", "false");
    elements.settingsMenu.hidden = true;
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !elements.settingsMenu.hidden) {
    elements.settingsToggle.setAttribute("aria-expanded", "false");
    elements.settingsMenu.hidden = true;
    elements.settingsToggle.focus();
  }
});

startLocationTracking();
