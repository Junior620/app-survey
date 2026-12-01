# Parcel mapping: build note and device test plan

## What needs a new development build

`expo-location` and `expo-keep-awake` are native modules, and `app.json` changed (the
`expo-location` plugin and the Android permissions `ACCESS_FINE_LOCATION` and
`ACCESS_COARSE_LOCATION`). The development build installed today does not contain them, and
the capture screen would crash on `requestForegroundPermissionsAsync`. Rebuild before testing:

```bash
npm run build:dev-client
```

(or `npx expo prebuild --clean` then `npx expo run:android`; the local `android/` folder is
stale and gitignored). JS-only changes after that reload through Metro as usual.

No background location: `ACCESS_BACKGROUND_LOCATION` and the foreground service are turned off
on purpose. A capture runs only while the app is in the foreground, with the screen kept on.

## Server prerequisite

Apply `supabase/migrations/013_parcel_mapping.sql` (`npm run db:push`) **before** a phone pushes
a capture. The push writes `geometry_versions_remote.site_id`, which only exists after 013.
Until then each `geometry_version` outbox row fails and retries with backoff (nothing is lost).
013 also adds the site-scoped policies and the trigger that reserves `validated` to
RESPONSABLE_SITE / ADMIN.

## What was verified here (no device)

- `npm run typecheck`, `npm test` (geometry tests in `src/mapping/geometry.test.ts`),
  `npx expo export --platform android`.
- Not verified: GPS behaviour, permission dialogs, SVG rendering, sync against Supabase.

## Device test plan

Use a real Android phone, outdoors. An emulator only checks the flows (its GPS is simulated
and is reported as `mocked`, so captures are refused, which is itself test 9).

Accounts: one AGENT_TERRAIN and one RESPONSABLE_SITE on the same site; one ADMIN.

1. **Permission, first use.** Open a plot → *Relever la parcelle (GPS)*. Expect the Android
   location dialog. Choose *While using the app*. Status card shows "Précision actuelle".
   Deny it on a second install: the card says access is refused, and *Relancer le GPS* asks again.
2. **Location off.** Turn location off in quick settings, open the screen. Expect the system
   dialog that turns it on; if refused, "La localisation du téléphone est désactivée".
3. **Default mode.** Declared 2 ha → *Point moyenné* is selected. Declared 4 ha or more →
   *Contour marché*. No declared area → *Contour marché*.
4. **Averaged point.** Stand in the open, *Démarrer la mesure*. The button stays disabled for
   about 10 s, then reads *Terminer la mesure*. The measure stops by itself at 30 s. Check the
   retained fixes, median accuracy and spread. Save → "Relevé envoyé en validation". The plot
   shows *En attente de validation* and the point with its accuracy circle.
5. **Poor accuracy.** Take a point under dense canopy or indoors near a window (accuracy above
   10 m). Expect a red "Précision … il faut 10 m ou mieux". *Enregistrer sans soumettre* works,
   and the plot shows *Point relevé (non soumis)* with the warning.
6. **Point on a plot of 4 ha or more.** Switch to *Point moyenné* on a 5 ha plot. Expect the
   error "le contour est obligatoire". The point can be saved but is not submitted.
7. **Walked contour, automatic vertices.** Choose 5 m, *Démarrer le parcours*, walk the edge of
   a field (at least 4 corners) and tap *Ajouter un sommet* at each corner. Watch the live
   trace, the distance and the provisional area. Walk a few metres past the start, then
   *Fermer le contour*. The overshoot is trimmed and the polygon is closed. Compare the area
   with the declared area. A gap above 30 % shows an orange warning but still submits.
8. **Self-intersection.** Walk a figure eight (or tap vertices in a crossing order with
   automatic vertices off). Expect "Le contour se croise", and saving is disabled.
9. **Mock location.** Turn on a mock-location app in developer options. Expect "Position
   simulée détectée", and saving is disabled.
10. **Interruption.** During a contour, press Home for 10 s, then come back. Expect "GPS
    interrompu", with the vertices kept and *Reprendre le GPS* available. During a point
    measure, the measure restarts. The screen must not turn off by itself while recording.
11. **Offline and sync.** Airplane mode, do tests 4 and 7, then go online. In Supabase, check
    `geometry_versions_remote`: one row per capture, with `site_id` and `parcelle_id` set and
    `payload.geojson` a Feature (6-decimal WGS84, closed ring). Check `parcelles.payload`:
    `superficieMesureeHa`, `methodeMesure`, `mappingStatus` and `geometryVersionId`.
12. **Site sharing.** On the RESPONSABLE_SITE phone, sync. *Cartographie* → *À valider* lists
    the plot, and its screen shows the same trace. An agent of another site does not get the row.
13. **Validation.** As RESPONSABLE_SITE, *Valider la cartographie* → confirm. The plot shows
    *Cartographie validée*. After the agent's phone syncs, it shows *validé le …* too. As
    AGENT_TERRAIN, the button is not shown. Calling the server directly with an agent token
    to set `mappingStatus = 'validated'` must fail with `mapping_validation_forbidden`.
14. **Edit after validation.** As the agent, before syncing the validation, change the
    plot's declared area and sync. The plot must stay *validée* on the server (trigger 013).
    A new capture puts it back to *En attente de validation*.
15. **Re-capture.** Take a second capture on a validated plot. Expect a new
    `geometry_versions` row (the old one is kept), measured area and status from the new one.

## Interactive map (MapLibre), added after the first test round

The map needs another new development build: `@maplibre/maplibre-react-native`,
`expo-document-picker` and `expo-sharing` are native modules. On an older build every screen
still opens: the map is replaced by the plain trace and a message asks for the new version.

Satellite tiles come from `EXPO_PUBLIC_MAP_SATELLITE_TILES` (default: Esri World Imagery). Check
the provider's terms before a production rollout, especially for downloaded areas.

16. **Basemaps.** On *Relever la parcelle*, the map shows the satellite imagery. Switch to *Plan*
    (OpenStreetMap) and back. Pinch, pan and rotate; the compass resets north. The blue dot and
    its accuracy disc follow the phone. The other mapped plots of the site appear in colour.
17. **Map inside the page.** Pan the map vertically: the page must not scroll at the same time.
18. **Drawn contour.** Choose *Dessin sur carte*, *Commencer le dessin*, tap 5 corners of a field
    on the imagery, then use *Ajouter à la croix* for one more. *Fermer le contour*: the area is
    shown, with the warning "Contour dessiné sur l'image satellite". Saving submits it.
19. **Correcting vertices.** On a walked contour in review, tap a vertex: it turns white. Pan so
    the cross sits on the right spot, *Déplacer ici*. The warning "1 sommet(s) placé(s) ou
    déplacé(s)" appears. *Supprimer* removes a vertex.
20. **Site map.** *Cartographie* → *Voir sur la carte*: every mapped plot, coloured by status
    (green validated, orange to validate, blue not submitted). Tap a plot: its card opens, and
    *Ouvrir la parcelle* goes to its screen.
21. **Export.** On the site map, export icon → *GeoJSON*, share to Drive or e-mail, open it in
    QGIS: plots in the right place, attributes filled. Same with *KML* in Google Earth.
22. **Downloaded area.** With Wi-Fi, *Cartes hors ligne* → *Zone des parcelles du site*. Read the
    size estimate, download, wait for *Prête*. Airplane mode, restart the app, open the site
    map: the imagery is shown where the area was downloaded, grey elsewhere.
23. **MBTiles.** Copy a raster `.mbtiles` (made with QGIS *Generate XYZ tiles (MBTiles)*) to the
    phone, *Importer un fichier MBTiles*. It appears as a basemap chip; select it offline. A vector
    MBTiles (`pbf`) is refused with a message. Not yet verified on a device: MBTiles display.
24. **GPS questions.** In the admin editor, add a *Point GPS*, a *Ligne GPS* and a *Surface GPS*
    question, publish, and fill the questionnaire: each opens the full-screen map; the point
    takes the GPS position or the cross; the line and the area take positions, taps on the map,
    or automatic recording every 5 m. The answer shows a small map and a summary. A crossing
    area cannot be saved.
