package com.jlmac.campingmap;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.net.URI;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class BaiduRouteTest {
    private static JSONObject point(double lat, double lng) throws JSONException {
        return new JSONObject().put("lat", lat).put("lng", lng)
            .put("name", "private name").put("notes", "private notes").put("uid", "private id");
    }

    @Test public void twoPointsUseWgsLatitudeFirstAndOmitViaPoints() throws Exception {
        JSONArray points = new JSONArray().put(point(25.125, 102.875)).put(point(30.5, 120.25));
        URI route = URI.create(BaiduRoute.app(points));
        assertEquals("baidumap", route.getScheme());
        assertEquals("map", route.getHost());
        assertEquals("/direction", route.getPath());
        assertEquals("origin=25.125,102.875&destination=30.5,120.25"
            + "&coord_type=wgs84&mode=driving&src=andr.jlmac.campingmap", route.getQuery());
    }

    @Test public void tenPointsKeepOrderAndEncodeOnlyAnonymousStopsOnce() throws Exception {
        JSONArray points = new JSONArray();
        for (int i = 0; i < 10; i++) points.put(point(25.125 + i, 102.875 + i));
        URI route = URI.create(BaiduRoute.app(points));
        assertTrue(route.getRawQuery().contains("&viaPoints=%7B"));
        String decoded = route.getQuery();
        assertTrue(decoded.startsWith("origin=25.125,102.875&destination=34.125,111.875&"));
        assertFalse(decoded.contains("private"));
        String[] parts = decoded.split("&viaPoints=", -1);
        assertEquals(2, parts.length);
        JSONObject payload = new JSONObject(parts[1]);
        assertEquals(1, payload.length());
        JSONArray via = payload.getJSONArray("viaPoints");
        assertEquals(8, via.length());
        for (int i = 0; i < via.length(); i++) {
            JSONObject stop = via.getJSONObject(i);
            assertEquals(3, stop.length());
            assertEquals("地点" + (i + 2), stop.getString("name"));
            assertEquals(26.125 + i, stop.getDouble("lat"), 0.0);
            assertEquals(103.875 + i, stop.getDouble("lng"), 0.0);
        }
    }

    @Test public void invalidStopsRejectTheEntireRoute() throws Exception {
        assertThrows(IllegalArgumentException.class, () -> BaiduRoute.app(null));
        JSONArray points = new JSONArray().put(point(25, 102));
        assertThrows(IllegalArgumentException.class, () -> BaiduRoute.app(points));
        for (int i = 0; i < 10; i++) points.put(point(26, 103));
        assertThrows(IllegalArgumentException.class, () -> BaiduRoute.app(points));
        for (Object invalid : new Object[]{
            JSONObject.NULL, "25,102", new JSONObject().put("lat", 25),
            point(25, 102).put("lat", "25"), point(25, 102).put("lng", false),
            point(90.01, 102), point(25, -180.01)
        }) {
            JSONArray route = new JSONArray().put(point(25, 102)).put(invalid).put(point(28, 105));
            assertThrows(IllegalArgumentException.class, () -> BaiduRoute.app(route));
        }
    }
}
