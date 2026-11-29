// 範圍 A(東擴版:核心區 + 逢甲/水湳/北屯/機捷特區/太平/廍子/大坑圓環 + 台74線西/北/東三段;南,西,北,東 = 24.130,120.620,24.202,120.745,約 12.7 × 8.0 km),
// 外擴約 150 m 緩衝,建置時再裁回。內容和 m0_area.overpassql 相同:道路、建築(含 multipolygon)、綠地、水系。
[out:json][timeout:300][maxsize:1073741824];
(
  way["highway"](24.1286,120.6185,24.2034,120.7465);
  way["building"](24.1286,120.6185,24.2034,120.7465);
  relation["building"](24.1286,120.6185,24.2034,120.7465);
  way["leisure"~"^(park|garden|pitch|playground)$"](24.1286,120.6185,24.2034,120.7465);
  way["landuse"~"^(grass|recreation_ground|village_green|forest|meadow)$"](24.1286,120.6185,24.2034,120.7465);
  relation["leisure"="park"](24.1286,120.6185,24.2034,120.7465);
  way["natural"~"^(water|wood|scrub|grassland)$"](24.1286,120.6185,24.2034,120.7465);
  way["waterway"](24.1286,120.6185,24.2034,120.7465);
);
out geom;
