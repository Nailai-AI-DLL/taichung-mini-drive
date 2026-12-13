[out:json][date:"2026-11-20T02:01:07Z"][timeout:90];
(
  way["landuse"~"^(farmland|farmyard|orchard|plant_nursery|allotments|vineyard|greenhouse_horticulture|brownfield|greenfield|railway|industrial|construction)$"](24.1286,120.6185,24.2034,120.7465);
  relation["landuse"~"^(farmland|farmyard|orchard|plant_nursery|allotments|vineyard|greenhouse_horticulture|brownfield|greenfield|railway|industrial|construction)$"](24.1286,120.6185,24.2034,120.7465);
  way["amenity"~"^(parking|school|university|college|kindergarten)$"](24.1286,120.6185,24.2034,120.7465);
  relation["amenity"~"^(parking|school|university|college|kindergarten)$"](24.1286,120.6185,24.2034,120.7465);
);
out geom;
