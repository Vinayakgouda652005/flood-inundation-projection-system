
/**
 * Flood Service Layer (API Client)
 *
 * Communicates with the FastAPI backend and provides supporting
 * location, dashboard, forecast, and GIS methods.
 */

import {
  BASIN_LOCATIONS,
  CURRENT_SUMMARY,
  FORECAST_TIMELINE,
  HYDRO_STATIONS,
  AFFECTED_LOCATIONS,
  INUNDATION_POLYGONS,
  RIVER_CENTERLINE,
  SETTLEMENT_MARKERS,
  ROAD_SEGMENTS,
  INITIAL_PREDICTION_RESULT,
} from "../data/mockData.js";

// Local FastAPI backend by default.
// Set VITE_API_BASE_URL in frontend/.env to override it.
export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:8000"
).replace(/\/+$/, "");

export const PRESET_LOCATIONS = [
  { name: "Bengaluru, Karnataka", latitude: 12.9716, longitude: 77.5946, region: "South" },
  { name: "Vijayawada, Krishna Basin, Andhra Pradesh", latitude: 16.5062, longitude: 80.648, region: "East Coast" },
  { name: "Patna, Ganga Basin, Bihar", latitude: 25.5941, longitude: 85.1376, region: "Ganges Plains" },
  { name: "Guwahati, Brahmaputra Basin, Assam", latitude: 26.1445, longitude: 91.7362, region: "North East" },
  { name: "Cuttack, Mahanadi Delta, Odisha", latitude: 20.4625, longitude: 85.883, region: "East Coast" },
  { name: "Varanasi, Middle Ganga, Uttar Pradesh", latitude: 25.3176, longitude: 82.9739, region: "Ganges Plains" },
  { name: "Mumbai, Mithi Basin, Maharashtra", latitude: 19.076, longitude: 72.8777, region: "West Coast" },
  { name: "Chennai, Adyar & Cooum Basins, Tamil Nadu", latitude: 13.0827, longitude: 80.2707, region: "South" },
  { name: "Kolkata, Hooghly Basin, West Bengal", latitude: 22.5726, longitude: 88.3639, region: "East" },
  { name: "Delhi, Yamuna Floodplain, NCR", latitude: 28.6139, longitude: 77.209, region: "North" },
  { name: "Srinagar, Jhelum Basin, Jammu & Kashmir", latitude: 34.0837, longitude: 74.7973, region: "North" },
  { name: "Surat, Tapi Basin, Gujarat", latitude: 21.1702, longitude: 72.8311, region: "West" },
  { name: "Kochi, Periyar Basin, Kerala", latitude: 9.9312, longitude: 76.2673, region: "South" },
  { name: "Hyderabad, Musi Basin, Telangana", latitude: 17.385, longitude: 78.4867, region: "South" },
  { name: "Pune, Mula-Mutha Basin, Maharashtra", latitude: 18.5204, longitude: 73.8567, region: "West" },
  { name: "Ahmedabad, Sabarmati Basin, Gujarat", latitude: 23.0225, longitude: 72.5714, region: "West" },
];

async function fetchJson(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const detail = data.detail
        ? typeof data.detail === "string"
          ? data.detail
          : JSON.stringify(data.detail)
        : `HTTP ${response.status}`;

      throw new Error(detail);
    }

    return data;
  } finally {
    clearTimeout(timeoutId);
  }
}

function classifyRisk(probability) {
  if (typeof probability !== "number" || !Number.isFinite(probability)) {
    return "PENDING";
  }

  if (probability >= 0.75) return "HIGH";
  if (probability >= 0.4) return "MODERATE";
  return "LOW";
}

export const floodService = {
  /**
   * Submit a flood prediction request.
   *
   * IMPORTANT:
   * Pass model_features from Prediction.jsx.
   * Missing features are not fabricated by this service.
   */
  async predictFlood({
    latitude,
    longitude,
    date,
    location_name,
    model_features = {},
  }) {
    if (
      latitude === undefined ||
      latitude === null ||
      !Number.isFinite(Number(latitude))
    ) {
      throw new Error("Valid latitude is required for prediction.");
    }

    if (
      longitude === undefined ||
      longitude === null ||
      !Number.isFinite(Number(longitude))
    ) {
      throw new Error("Valid longitude is required for prediction.");
    }

    if (!date) {
      throw new Error("Valid prediction date is required.");
    }

    const features =
      model_features &&
      typeof model_features === "object" &&
      !Array.isArray(model_features)
        ? model_features
        : {};

    const payload = {
      latitude: Number(Number(latitude).toFixed(6)),
      longitude: Number(Number(longitude).toFixed(6)),
      date: String(date),
      ...(location_name ? { location_name } : {}),
      model_features: features,
    };

    const url = `${API_BASE_URL}/api/predict`;

    console.log("[FloodService] API URL:", url);
    console.log("[FloodService] Request payload:", payload);

    let data;

    try {
      data = await fetchJson(
        url,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(payload),
        },
        20000
      );
    } catch (error) {
      console.error("[FloodService] Request failed:", error);

      if (error.name === "AbortError") {
        throw new Error("Prediction request timed out. Please try again.");
      }

      throw new Error(
        `Unable to obtain a prediction from ${API_BASE_URL}. ${error.message}`
      );
    }

    // Support both the direct backend response and wrapped responses.
    const result =
      data.raw && typeof data.raw === "object" ? data.raw : data;

    const probabilityValue =
      result.flood_probability ?? result.floodProbability ?? null;

    const probability =
      typeof probabilityValue === "number" &&
      Number.isFinite(probabilityValue)
        ? probabilityValue
        : null;

    const status = result.status || data.status || "UNKNOWN";

    const riskLevel = (
      result.risk_level ||
      result.riskLevel ||
      (probability !== null ? classifyRisk(probability) : "PENDING")
    ).toUpperCase();

    const response = {
      latitude: result.latitude ?? payload.latitude,
      longitude: result.longitude ?? payload.longitude,
      date: result.date ?? payload.date,
      location_name:
        result.location_name ?? location_name ?? "Selected location",
      flood_probability: probability,
      risk_level: riskLevel,
      flood_occurred: result.flood_occurred ?? null,
      status,
      message: result.message || data.message || "",
      request_id:
        result.request_id ??
        result.prediction_request_id ??
        data.request_id ??
        null,
      missing_features:
        result.missing_features ?? data.missing_features ?? [],
      available_features:
        result.available_features ?? data.available_features ?? [],
      inundation: result.inundation || {
        available: false,
        geojson: null,
        flooded_area_km2: null,
        max_depth_m: null,
        avg_depth_m: null,
      },
      raw: result,
    };

    console.log("[FloodService] Response:", response);
    console.log("[FloodService] Status:", response.status);
    console.log("[FloodService] Risk level:", response.risk_level);
    console.log("[FloodService] Missing features:", response.missing_features);

    return response;
  },

  /**
   * Retrieve forecast data from the backend.
   */
  async getForecast({ latitude, longitude, date }) {
    const query = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      date: String(date),
    });

    try {
      return await fetchJson(
        `${API_BASE_URL}/api/forecast?${query.toString()}`
      );
    } catch (error) {
      console.warn("[FloodService] Forecast unavailable:", error.message);
      return null;
    }
  },

  /**
   * Retrieve inundation geometry from the backend.
   */
  async getInundation({ latitude, longitude, date }) {
    const query = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      date: String(date),
    });

    try {
      return await fetchJson(
        `${API_BASE_URL}/api/inundation?${query.toString()}`
      );
    } catch (error) {
      console.warn("[FloodService] Inundation unavailable:", error.message);
      return null;
    }
  },

  /**
   * Reverse geocode coordinates using OpenStreetMap Nominatim.
   */
  async reverseGeocode(latitude, longitude) {
    try {
      const query = new URLSearchParams({
        format: "json",
        lat: String(latitude),
        lon: String(longitude),
        zoom: "14",
        addressdetails: "1",
      });

      const data = await fetchJson(
        `https://nominatim.openstreetmap.org/reverse?${query.toString()}`,
        { headers: { "Accept-Language": "en" } },
        4000
      );

      if (data?.display_name) {
        const address = data.address || {};
        const primaryName =
          address.city ||
          address.town ||
          address.suburb ||
          address.village ||
          address.county ||
          address.state_district ||
          address.state;

        const secondary = address.state || address.country;

        if (primaryName && secondary) {
          return `${primaryName}, ${secondary}`;
        }

        return data.display_name.split(",").slice(0, 3).join(",").trim();
      }
    } catch {
      // Continue to the preset-location fallback.
    }

    const closest = PRESET_LOCATIONS.find((location) => {
      const deltaLat = Math.abs(location.latitude - Number(latitude));
      const deltaLon = Math.abs(location.longitude - Number(longitude));
      return deltaLat < 0.25 && deltaLon < 0.25;
    });

    if (closest) return closest.name;

    return `Coordinates: ${Number(latitude).toFixed(4)}, ${Number(
      longitude
    ).toFixed(4)}`;
  },

  /**
   * Search preset locations and OpenStreetMap results.
   */
  async searchLocations(query) {
    if (!query || query.trim().length < 2) {
      return PRESET_LOCATIONS;
    }

    const normalizedQuery = query.toLowerCase().trim();

    const matchedPresets = PRESET_LOCATIONS.filter(
      (location) =>
        location.name.toLowerCase().includes(normalizedQuery) ||
        (location.region &&
          location.region.toLowerCase().includes(normalizedQuery))
    );

    try {
      const params = new URLSearchParams({
        format: "json",
        q: query,
        limit: "6",
        addressdetails: "1",
      });

      const results = await fetchJson(
        `https://nominatim.openstreetmap.org/search?${params.toString()}`,
        { headers: { "Accept-Language": "en" } },
        3500
      );

      const formatted = results.map((item) => ({
        name: item.display_name.split(",").slice(0, 3).join(",").trim(),
        latitude: Number.parseFloat(item.lat),
        longitude: Number.parseFloat(item.lon),
        region: item.type || "Location",
      }));

      const existingNames = new Set(
        matchedPresets.map((location) => location.name)
      );

      for (const location of formatted) {
        if (!existingNames.has(location.name)) {
          matchedPresets.push(location);
          existingNames.add(location.name);
        }
      }
    } catch {
      // Return preset matches if geocoding is unavailable.
    }

    return matchedPresets;
  },

  // Dashboard and map data helpers.
  async getBasins() {
    await new Promise((resolve) => setTimeout(resolve, 60));
    return BASIN_LOCATIONS;
  },

  async getDashboardSummary(basinId = "basin-krishna-lower") {
    await new Promise((resolve) => setTimeout(resolve, 60));

    const basin =
      BASIN_LOCATIONS.find((item) => item.id === basinId) ||
      BASIN_LOCATIONS[0];

    return {
      ...CURRENT_SUMMARY,
      locationName: basin.name,
      referenceRiver: basin.riverName,
    };
  },

  async getForecastTimeline(basinId = "basin-krishna-lower") {
    await new Promise((resolve) => setTimeout(resolve, 60));
    return FORECAST_TIMELINE;
  },

  async getHydrologicalStations(basinId = "basin-krishna-lower") {
    await new Promise((resolve) => setTimeout(resolve, 60));
    return HYDRO_STATIONS;
  },

  async getAffectedLocations(basinId = "basin-krishna-lower") {
    await new Promise((resolve) => setTimeout(resolve, 60));
    return AFFECTED_LOCATIONS;
  },

  async getInundationLayers(horizonHours = 24) {
    await new Promise((resolve) => setTimeout(resolve, 50));

    const validHorizon = [1, 3, 6, 12, 24].includes(horizonHours)
      ? horizonHours
      : 24;

    return {
      horizon: validHorizon,
      riverCenterline: RIVER_CENTERLINE,
      inundationPolygons: INUNDATION_POLYGONS[validHorizon],
      settlements: SETTLEMENT_MARKERS,
      roads: ROAD_SEGMENTS,
      stations: HYDRO_STATIONS,
    };
  },

  /**
   * Legacy simulation. This does not call the AI prediction endpoint.
   */
  async runPrediction(params) {
    await new Promise((resolve) => setTimeout(resolve, 400));

    const baseLevel = params.forecastRiverLevel || 8.42;
    const rainFactor = (params.rainfall || 125) / 100;

    const conditionMultiplier =
      params.initialWaterCondition === "High"
        ? 1.25
        : params.initialWaterCondition === "Elevated"
        ? 1.1
        : 1.0;

    const estimatedArea = Number(
      Math.min(
        38.5,
        Math.max(
          5.0,
          (baseLevel * 2.2 + rainFactor * 4.5) * conditionMultiplier
        )
      ).toFixed(1)
    );

    const estimatedMaxDepth = Number(
      Math.min(
        4.8,
        Math.max(
          0.8,
          (baseLevel * 0.28 + rainFactor * 0.4) * conditionMultiplier
        )
      ).toFixed(1)
    );

    const estimatedAvgDepth = Number(
      (estimatedMaxDepth * 0.52).toFixed(1)
    );

    let riskLevel = "LOW";

    if (estimatedMaxDepth >= 2.5 || baseLevel >= 8.5) {
      riskLevel = "VERY_HIGH";
    } else if (estimatedMaxDepth >= 1.8 || baseLevel >= 7.8) {
      riskLevel = "HIGH";
    } else if (estimatedMaxDepth >= 1.0 || baseLevel >= 6.5) {
      riskLevel = "MODERATE";
    }

    const highRiskArea = Number((estimatedArea * 0.32).toFixed(1));
    const moderateRiskArea = Number((estimatedArea * 0.42).toFixed(1));
    const lowRiskArea = Number(
      (estimatedArea - highRiskArea - moderateRiskArea).toFixed(1)
    );

    return {
      id: `PRD-${Date.now().toString().slice(-6)}`,
      timestamp: new Date().toISOString(),
      parameters: params,
      projectedFloodedAreaKm2: estimatedArea,
      maxDepthMeters: estimatedMaxDepth,
      avgDepthMeters: estimatedAvgDepth,
      riskLevel,
      forecastDurationHours: params.forecastDurationHours || 24,
      affectedLocationsCount: riskLevel === "VERY_HIGH" ? 14 : 11,
      highRiskAreaKm2: highRiskArea,
      moderateRiskAreaKm2: moderateRiskArea,
      lowRiskAreaKm2: lowRiskArea,
    };
  },

  getInitialPrediction() {
    return INITIAL_PREDICTION_RESULT;
  },
};
