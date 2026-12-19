package com.jlmac.campingmap;

import java.io.UnsupportedEncodingException;
import java.math.BigDecimal;
import java.net.URLEncoder;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Driving preview in selection order. Never forward names or other saved fields. */
final class BaiduRoute {
    private BaiduRoute() {}

    static String app(JSONArray points) throws JSONException, UnsupportedEncodingException {
        if (points == null || points.length() < 2 || points.length() > 10) {
            throw new IllegalArgumentException("invalid_baidu_route");
        }
        String origin = null, destination = null;
        JSONArray via = new JSONArray();
        for (int i = 0; i < points.length(); i++) {
            JSONObject point = points.optJSONObject(i);
            if (point == null || !(point.opt("lat") instanceof Number) || !(point.opt("lng") instanceof Number)) {
                throw new IllegalArgumentException("invalid_baidu_route");
            }
            double lat = point.getDouble("lat"), lng = point.getDouble("lng");
            if (!BaiduMarker.valid(lat, lng)) throw new IllegalArgumentException("invalid_baidu_route");
            if (i == 0 || i == points.length() - 1) {
                String position = BigDecimal.valueOf(lat).toPlainString() + "," + BigDecimal.valueOf(lng).toPlainString();
                if (i == 0) origin = position;
                else destination = position;
            } else {
                via.put(new JSONObject().put("name", "地点" + (i + 1)).put("lat", lat).put("lng", lng));
            }
        }
        String route = "baidumap://map/direction?origin=" + origin + "&destination=" + destination
            + "&coord_type=wgs84&mode=driving&src=andr.jlmac.campingmap";
        if (via.length() == 0) return route;
        String payload = new JSONObject().put("viaPoints", via).toString();
        return route + "&viaPoints=" + URLEncoder.encode(payload, "UTF-8");
    }
}
