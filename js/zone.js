/* Ma zone de recherche (page contenu/zone.md, bloc <div data-zone>)
   - Adresses et zone en voiture : Géoplateforme de l'IGN (data.geopf.fr), gratuite, sans clé.
   - Transports en commun : réseau Tisséo pré-calculé dans donnees/tisseo-reseau.json
     (à régénérer avec outils/tisseo-reseau.py quand Tisséo change ses horaires).
   - Communes : donnees/communes.json (geo.api.gouv.fr, départements 31, 81, 82, 32, 11, 09). */
(function(){
  var IGN = "https://data.geopf.fr/";
  var MARCHE = 75 / 1.25;          /* mètres « à vol d'oiseau » parcourus en 1 min de marche (4,5 km/h, détours compris) */
  var MARCHE_MAX = 15;             /* minutes de marche maximum vers ou depuis un arrêt */
  var ATTENTE_MAX = 15;            /* attente maximum comptée à un arrêt (minutes) */
  var CORRESPONDANCE = 2;          /* minutes ajoutées à chaque changement */

  var FORMATIONS = {
    tourisme: {nom:"BTS Tourisme", mots:["agence de voyages","office de tourisme","hôtel","tour-opérateur","camping","résidence de tourisme","compagnie aérienne","location de voitures","musée","organisateur d'événements"]},
    mco: {nom:"BTS MCO", mots:["magasin de prêt-à-porter","supermarché","magasin de sport","boutique","magasin de bricolage","parfumerie","opticien","magasin d'électroménager","jardinerie","concession automobile"]},
    ndrc: {nom:"BTS NDRC", mots:["agence immobilière","banque","assurance","concession automobile","agence d'intérim","grossiste","agence de communication","opérateur téléphonique","courtier","centre d'appels"]},
    sup: {nom:"Bachelor ou Mastère", mots:["siège social","agence de communication","cabinet de conseil","banque","assurance","grande distribution","agence de voyages","hôtel","agence d'intérim","start-up"]},
    autre: {nom:"Autre formation", mots:["entreprise","commerce","agence","hôtel","magasin","bureau"]}
  };

  function echap(t){ return String(t).replace(/[&<>"]/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]; }); }
  function distance(a, b, c, d){ /* mètres entre (lat a, lon b) et (lat c, lon d) */
    var R = 6371000, r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r;
    return R * Math.sqrt(x * x + y * y);
  }
  function json(url){ return fetch(url).then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); }); }
  function geocoder(q){
    return json(IGN + "geocodage/search?limit=5&lat=43.6045&lon=1.4440&q=" + encodeURIComponent(q)).then(function(j){ return j.features || []; });
  }
  function telecharger(nom, blob){
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nom;
    document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  /* ---------- Réseau Tisséo : temps de trajet estimé depuis un point (RAPTOR simplifié, 3 montées max) ---------- */
  var reseau = null, voisins = null;
  function prepareReseau(R){
    var A = R.arrets, n = A.length, grille = {}, cle = function(la, lo){ return Math.floor(la / 0.004) + ":" + Math.floor(lo / 0.006); };
    A.forEach(function(a, i){ var k = cle(a[0], a[1]); (grille[k] = grille[k] || []).push(i); });
    R.grille = grille; R.cle = cle;
    voisins = []; /* correspondances à pied de moins de 400 m */
    for(var i = 0; i < n; i++){
      var v = [], gi = Math.floor(A[i][0] / 0.004), gj = Math.floor(A[i][1] / 0.006);
      for(var di = -1; di <= 1; di++) for(var dj = -1; dj <= 1; dj++){
        (grille[(gi + di) + ":" + (gj + dj)] || []).forEach(function(j){
          if(j === i) return; var d = distance(A[i][0], A[i][1], A[j][0], A[j][1]); if(d < 400) v.push([j, d / MARCHE]);
        });
      }
      voisins.push(v);
    }
    return R;
  }
  function arretsProches(la, lo, metres){
    var R = reseau, A = R.arrets, out = [], pas = Math.ceil(metres / 400) + 1, gi = Math.floor(la / 0.004), gj = Math.floor(lo / 0.006);
    for(var di = -pas; di <= pas; di++) for(var dj = -pas; dj <= pas; dj++){
      (R.grille[(gi + di) + ":" + (gj + dj)] || []).forEach(function(i){ var d = distance(la, lo, A[i][0], A[i][1]); if(d <= metres) out.push([i, d]); });
    }
    return out;
  }
  function tempsTransports(la, lo){
    var A = reseau.arrets, n = A.length, meilleur = new Float64Array(n).fill(Infinity), marques = [];
    arretsProches(la, lo, MARCHE_MAX * MARCHE).forEach(function(p){ meilleur[p[0]] = p[1] / MARCHE; });
    var precedent = Float64Array.from(meilleur);
    for(var tour = 0; tour < 3; tour++){
      var nouveau = Float64Array.from(meilleur), change = false;
      reseau.lignes.forEach(function(l){
        var attente = Math.min(l.h / 2, ATTENTE_MAX) + (tour ? CORRESPONDANCE : 0), courant = Infinity;
        for(var j = 0; j < l.s.length; j++){
          var s = l.s[j], t = l.t[j];
          if(courant + t < nouveau[s]){ nouveau[s] = courant + t; change = true; }
          if(precedent[s] < Infinity) courant = Math.min(courant, precedent[s] + attente - t);
        }
      });
      /* correspondances à pied */
      var apresMarche = Float64Array.from(nouveau);
      for(var i = 0; i < n; i++) if(nouveau[i] < meilleur[i]) voisins[i].forEach(function(v){ var t = nouveau[i] + v[1]; if(t < apresMarche[v[0]]) apresMarche[v[0]] = t; });
      for(i = 0; i < n; i++) if(apresMarche[i] < meilleur[i]) meilleur[i] = apresMarche[i];
      precedent = apresMarche;
      if(!change) break;
    }
    return meilleur;
  }
  function tempsVers(temps, la, lo, origine){
    var t = distance(origine[0], origine[1], la, lo) / MARCHE; /* tout à pied */
    arretsProches(la, lo, MARCHE_MAX * MARCHE).forEach(function(p){ var x = temps[p[0]] + p[1] / MARCHE; if(x < t) t = x; });
    return t;
  }

  /* ---------- Géométrie ---------- */
  function polygones(geom){
    if(!geom) return [];
    if(geom.type === "Polygon") return [geom.coordinates];
    if(geom.type === "MultiPolygon") return geom.coordinates;
    return [];
  }
  function dansAnneau(x, y, anneau){
    var dedans = false;
    for(var i = 0, j = anneau.length - 1; i < anneau.length; j = i++){
      var xi = anneau[i][0], yi = anneau[i][1], xj = anneau[j][0], yj = anneau[j][1];
      if(((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) dedans = !dedans;
    }
    return dedans;
  }
  function dansZone(polys, lo, la){
    return polys.some(function(p){ return dansAnneau(lo, la, p[0]) && !p.slice(1).some(function(trou){ return dansAnneau(lo, la, trou); }); });
  }

  /* ---------- Interface ---------- */
  window.KitZone = function(zone){
    var L = window.L;
    var etat = {origine:null, libelle:"", voiture:null, temps:null, cercles:[], communes:[]};
    zone.className = "quiz zone";
    zone.innerHTML = '<span class="quiz-etiquette">Ma zone de recherche</span><h2>Jusqu\'où peux-tu aller travailler ?</h2>'
      + '<form class="zone-form" novalidate>'
      + '<label class="champ">1. Ta formation<select name="formation">' + Object.keys(FORMATIONS).map(function(k){ return '<option value="' + k + '">' + FORMATIONS[k].nom + '</option>'; }).join("") + '</select></label>'
      + '<label class="champ">2. D\'où pars-tu ? <span class="aide">Ta commune suffit, par exemple « Blagnac » ou « Toulouse Saint-Cyprien ».</span><input name="adresse" type="text" autocomplete="off" placeholder="Commune ou adresse" list="zone-propositions"><datalist id="zone-propositions"></datalist></label>'
      + '<fieldset><legend>3. As-tu le permis B ?</legend><div class="options">'
      + '<label><input type="radio" name="permis" value="voiture" checked> Oui, avec une voiture</label>'
      + '<label><input type="radio" name="permis" value="sans"> Oui, mais sans voiture</label>'
      + '<label><input type="radio" name="permis" value="non"> Non</label></div></fieldset>'
      + '<label class="champ" data-voiture>4. Combien de kilomètres es-tu prêt·e à faire en voiture ? <output name="kmv">20 km</output><input type="range" name="km" min="5" max="60" step="5" value="20"></label>'
      + '<label class="champ">5. Combien de temps maximum en transports en commun (Tisséo) ? <output name="tcv">45 min</output><input type="range" name="tc" min="15" max="75" step="5" value="45"></label>'
      + '<button class="bouton noir" type="submit">Voir ma zone</button>'
      + '</form><div class="zone-resultat" hidden>'
      + '<div class="zone-legende"><span class="v">Zone en voiture</span><span class="t">Zone en transports Tisséo</span><span class="m">Métro et tram</span></div>'
      + '<div class="zone-carte" role="region" aria-label="Carte de ta zone de recherche"></div>'
      + '<div class="zone-actions"><button type="button" class="bouton jaune" data-png>Télécharger ma carte (image)</button><button type="button" class="bouton noir" data-kml>Télécharger pour Google My Maps</button></div>'
      + '<p class="zone-resume" aria-live="polite"></p>'
      + '<div class="zone-recherche"></div>'
      + '<div class="zone-test"><h3>Teste une entreprise</h3><p>Colle l\'adresse d\'une entreprise pour savoir si elle est dans ta zone et combien de temps il te faut pour y aller.</p>'
      + '<form class="zone-test-form"><input name="entreprise" type="text" placeholder="Adresse de l\'entreprise" autocomplete="off"><button class="bouton noir" type="submit">Calculer</button></form><div class="zone-test-res" aria-live="polite"></div></div>'
      + '<div class="zone-communes"></div></div>';

    var f = zone.querySelector(".zone-form"), res = zone.querySelector(".zone-resultat"), carteEl = zone.querySelector(".zone-carte"), resume = zone.querySelector(".zone-resume");
    var dl = zone.querySelector("#zone-propositions"), minuteur = null;
    function majCurseurs(){
      f.kmv.value = f.km.value + " km"; f.tcv.value = f.tc.value + " min";
      zone.querySelector("[data-voiture]").hidden = f.permis.value !== "voiture";
    }
    f.addEventListener("input", function(e){
      majCurseurs();
      if(e.target.name === "adresse"){
        clearTimeout(minuteur); var q = f.adresse.value.trim(); if(q.length < 3) return;
        minuteur = setTimeout(function(){ geocoder(q).then(function(r){ dl.innerHTML = r.map(function(x){ return '<option value="' + echap(x.properties.label) + '">'; }).join(""); }).catch(function(){}); }, 300);
      }
    });
    f.addEventListener("change", majCurseurs); majCurseurs();

    var carte = null, couches = null;
    function initCarte(){
      if(carte) return;
      carte = L.map(carteEl, {scrollWheelZoom:false, preferCanvas:false});
      L.tileLayer(IGN + "wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png",
        {maxZoom:18, minZoom:6, crossOrigin:true, attribution:'Fond © <a href="https://www.ign.fr" target="_blank" rel="noopener">IGN</a> · Réseau © Tisséo (open data)'}).addTo(carte);
      carte.createPane("voiture").style.cssText = "z-index:410;opacity:.28";
      carte.createPane("tc").style.cssText = "z-index:420;opacity:.45";
      couches = L.layerGroup().addTo(carte);
    }

    function lignesFortes(){
      var g = L.layerGroup();
      reseau.lignes.forEach(function(l){
        if(l.m > 1) return;
        g.addLayer(L.polyline(l.s.map(function(s){ return [reseau.arrets[s][0], reseau.arrets[s][1]]; }), {color:"#" + (l.c || "333"), weight:4, opacity:.9, interactive:false}));
      });
      return g;
    }

    function calculer(e){
      e.preventDefault();
      var q = f.adresse.value.trim();
      if(!q){ f.adresse.focus(); return; }
      var bouton = f.querySelector("button[type=submit]"); bouton.disabled = true; bouton.textContent = "Calcul en cours…";
      var fini = function(){ bouton.disabled = false; bouton.textContent = "Voir ma zone"; };
      geocoder(q).then(function(r){
        if(!r.length) throw new Error("adresse");
        var p = r[0]; etat.origine = [p.geometry.coordinates[1], p.geometry.coordinates[0]]; etat.libelle = p.properties.label;
        var km = f.permis.value === "voiture" ? +f.km.value : 0;
        var voiture = km ? json(IGN + "navigation/isochrone?resource=bdtopo-valhalla&profile=car&costType=distance&distanceUnit=kilometer&geometryFormat=geojson&costValue=" + km + "&point=" + etat.origine[1] + "," + etat.origine[0]).then(function(j){ return j.geometry; }).catch(function(){ return "erreur"; }) : Promise.resolve(null);
        return voiture.then(function(g){
          etat.voiture = g === "erreur" ? null : g; etat.erreurVoiture = g === "erreur";
          etat.km = km; etat.tc = +f.tc.value;
          etat.temps = tempsTransports(etat.origine[0], etat.origine[1]);
          dessiner();
        });
      }).then(fini, function(err){
        fini(); res.hidden = false;
        resume.innerHTML = err && err.message === "adresse" ? "Adresse introuvable. Essaie avec le nom de ta commune." : "La carte n'a pas pu être chargée. Vérifie ta connexion et réessaie.";
      });
    }
    f.addEventListener("submit", calculer);

    function dessiner(){
      res.hidden = false; initCarte(); couches.clearLayers();
      var o = etat.origine, T = etat.tc, A = reseau.arrets, polys = polygones(etat.voiture);
      if(etat.voiture){
        couches.addLayer(L.geoJSON(etat.voiture, {pane:"voiture", style:{fillColor:"#EE7A1E", fillOpacity:1, weight:0}, interactive:false}));
      }
      /* zone en transports : un disque autour de chaque arrêt atteint, rayon = marche possible avec le temps restant */
      etat.cercles = [[o[0], o[1], Math.min(T, MARCHE_MAX) * MARCHE]];
      for(var i = 0; i < A.length; i++){
        var reste = T - etat.temps[i];
        if(reste > 0) etat.cercles.push([A[i][0], A[i][1], Math.min(reste, MARCHE_MAX) * MARCHE]);
      }
      etat.cercles.forEach(function(c){ couches.addLayer(L.circle([c[0], c[1]], {radius:c[2], pane:"tc", stroke:false, fillColor:"#1565C0", fillOpacity:1, interactive:false})); });
      couches.addLayer(lignesFortes());
      couches.addLayer(L.marker(o, {title:"Ton point de départ"}).bindPopup("Ton point de départ"));
      var bornes = L.latLngBounds([o]);
      etat.cercles.forEach(function(c){ bornes.extend(L.latLng(c[0], c[1]).toBounds(c[2] * 2)); });
      polys.forEach(function(p){ p[0].forEach(function(pt){ bornes.extend([pt[1], pt[0]]); }); });
      carte.invalidateSize(); carte.fitBounds(bornes, {padding:[20, 20], maxZoom:13});

      /* communes de la zone */
      etat.communes = COMMUNES.map(function(c){
        var enVoiture = polys.length ? dansZone(polys, c[2], c[1]) : false;
        var t = distance(o[0], o[1], c[1], c[2]) < 40000 ? tempsVers(etat.temps, c[1], c[2], o) : Infinity;
        return {nom:c[0], la:c[1], lo:c[2], pop:c[3], cp:c[4], voiture:enVoiture, tc:t <= T ? Math.round(t) : null};
      }).filter(function(c){ return c.voiture || c.tc !== null; }).sort(function(a, b){ return b.pop - a.pop; });

      var nbV = etat.communes.filter(function(c){ return c.voiture; }).length, nbT = etat.communes.filter(function(c){ return c.tc !== null; }).length;
      resume.innerHTML = 'Depuis <strong>' + echap(etat.libelle) + '</strong> : '
        + (etat.km ? '<strong>' + nbV + ' communes</strong> à moins de ' + etat.km + ' km en voiture, ' : '')
        + '<strong>' + nbT + ' communes</strong> accessibles en moins de ' + T + ' min en transports Tisséo (estimation, heure de pointe du matin).'
        + (etat.erreurVoiture ? ' <em>La zone en voiture n\'a pas pu être calculée, réessaie plus tard.</em>' : '')
        + (nbT <= 1 ? ' <em>Peu ou pas de lignes Tisséo près de chez toi : pense aussi au TER et aux cars liO, non comptés ici.</em>' : '');
      zone.querySelector(".zone-legende .v").hidden = !etat.voiture;
      afficherRecherche(); afficherCommunes();
    }

    function lienMaps(mot, lieu){ return "https://www.google.com/maps/search/" + encodeURIComponent(mot + " " + lieu); }
    function lienPJ(mot, c){ return "https://www.pagesjaunes.fr/annuaire/chercherlespros?quoiqui=" + encodeURIComponent(mot) + "&ou=" + encodeURIComponent(c.nom + (c.cp ? " (" + c.cp + ")" : "")); }
    var motChoisi = null;
    function afficherRecherche(){
      var F = FORMATIONS[f.formation.value]; if(!motChoisi || F.mots.indexOf(motChoisi) < 0) motChoisi = F.mots[0];
      zone.querySelector(".zone-recherche").innerHTML = '<h3>Trouve des entreprises dans ta zone (' + echap(F.nom) + ')</h3>'
        + '<p>Choisis un type de structure, puis clique sur une commune pour ouvrir Google Maps ou les Pages Jaunes.</p><div class="zone-mots">'
        + F.mots.map(function(m){ return '<button type="button" class="' + (m === motChoisi ? "actif" : "") + '" data-mot="' + echap(m) + '">' + echap(m) + '</button>'; }).join("") + '</div>';
      zone.querySelectorAll("[data-mot]").forEach(function(b){ b.onclick = function(){ motChoisi = b.dataset.mot; afficherRecherche(); afficherCommunes(); }; });
    }
    function afficherCommunes(){
      var liste = etat.communes.slice(0, 40), plus = etat.communes.length - liste.length;
      zone.querySelector(".zone-communes").innerHTML = '<h3>Les communes de ta zone</h3>'
        + '<div class="tableau-defile"><table><thead><tr><th>Commune</th><th>En voiture</th><th>En transports</th><th>Chercher « ' + echap(motChoisi) + ' »</th></tr></thead><tbody>'
        + liste.map(function(c){
          return '<tr><td>' + echap(c.nom) + '</td><td>' + (c.voiture ? "✓" : "–") + '</td><td>' + (c.tc !== null ? "≈ " + c.tc + " min" : "–") + '</td>'
            + '<td><a href="' + lienMaps(motChoisi, c.nom + " " + c.cp) + '" target="_blank" rel="noopener">Google Maps</a> · <a href="' + lienPJ(motChoisi, c) + '" target="_blank" rel="noopener">Pages Jaunes</a></td></tr>';
        }).join("") + '</tbody></table></div>'
        + (plus > 0 ? '<p class="petit">Et ' + plus + ' autres petites communes, visibles dans le fichier pour Google My Maps.</p>' : '');
    }
    f.formation.addEventListener("change", function(){ if(etat.origine){ afficherRecherche(); afficherCommunes(); } });

    /* Teste une entreprise */
    zone.querySelector(".zone-test-form").addEventListener("submit", function(e){
      e.preventDefault();
      var sortie = zone.querySelector(".zone-test-res"), q = this.entreprise.value.trim(); if(!q || !etat.origine) return;
      sortie.textContent = "Calcul en cours…";
      geocoder(q).then(function(r){
        if(!r.length){ sortie.textContent = "Adresse introuvable."; return; }
        var p = r[0], la = p.geometry.coordinates[1], lo = p.geometry.coordinates[0], o = etat.origine;
        var t = tempsVers(etat.temps, la, lo, o), polys = polygones(etat.voiture);
        var dansV = polys.length && dansZone(polys, lo, la);
        var route = json(IGN + "navigation/itineraire?resource=bdtopo-osrm&profile=car&optimization=fastest&start=" + o[1] + "," + o[0] + "&end=" + lo + "," + la + "&distanceUnit=kilometer&timeUnit=minute&getSteps=false&geometryFormat=geojson").catch(function(){ return null; });
        route.then(function(it){
          var lienTC = "https://www.google.com/maps/dir/?api=1&origin=" + encodeURIComponent(etat.libelle) + "&destination=" + encodeURIComponent(p.properties.label) + "&travelmode=transit";
          sortie.innerHTML = '<p><strong>' + echap(p.properties.label) + '</strong></p><ul>'
            + (it && it.distance ? '<li>🚗 En voiture : ' + Math.round(it.distance) + ' km, environ ' + Math.round(it.duration) + ' min' + (etat.km ? (dansV ? " (dans ta zone)" : " (hors de ta zone de " + etat.km + " km)") : "") + '</li>' : '')
            + '<li>🚇 En transports Tisséo : ' + (isFinite(t) && t < 180 ? "environ " + Math.round(t) + " min" + (t <= etat.tc ? " (dans ta zone)" : " (au-delà de tes " + etat.tc + " min)") : "pas de trajet trouvé sur le réseau Tisséo") + '</li></ul>'
            + '<p><a href="' + lienTC + '" target="_blank" rel="noopener">Vérifier l\'itinéraire exact sur Google Maps</a> (horaires du jour, TER compris)</p>';
          L.marker([la, lo], {title:p.properties.label}).addTo(couches).bindPopup(echap(p.properties.label)).openPopup();
        });
      }).catch(function(){ sortie.textContent = "Le calcul n'a pas fonctionné, réessaie."; });
    });

    /* Téléchargement de la carte en image */
    zone.querySelector("[data-png]").addEventListener("click", function(){
      var taille = carte.getSize(), echelle = 2, cv = document.createElement("canvas"), ctx = cv.getContext("2d"), marge = 70;
      cv.width = taille.x * echelle; cv.height = (taille.y + marge) * echelle; ctx.scale(echelle, echelle);
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, taille.x, taille.y + marge);
      var base = carteEl.getBoundingClientRect();
      carteEl.querySelectorAll(".leaflet-tile-pane img.leaflet-tile-loaded").forEach(function(img){
        var r = img.getBoundingClientRect(); try{ ctx.drawImage(img, r.left - base.left, r.top - base.top, r.width, r.height); }catch(e){}
      });
      var pt = function(la, lo){ return carte.latLngToContainerPoint([la, lo]); };
      if(etat.voiture){
        ctx.save(); ctx.globalAlpha = .28; ctx.fillStyle = "#EE7A1E"; ctx.beginPath();
        polygones(etat.voiture).forEach(function(p){ p.forEach(function(anneau){ anneau.forEach(function(c, k){ var q = pt(c[1], c[0]); if(k) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }); ctx.closePath(); }); });
        ctx.fill("evenodd"); ctx.restore();
      }
      var calque = document.createElement("canvas"); calque.width = cv.width; calque.height = cv.height; var c2 = calque.getContext("2d"); c2.scale(echelle, echelle); c2.fillStyle = "#1565C0";
      etat.cercles.forEach(function(c){
        var centre = pt(c[0], c[1]), bord = pt(c[0], c[1] + c[2] / (111320 * Math.cos(c[0] * Math.PI / 180)));
        c2.beginPath(); c2.arc(centre.x, centre.y, Math.abs(bord.x - centre.x), 0, 2 * Math.PI); c2.fill();
      });
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = .45; ctx.drawImage(calque, 0, 0); ctx.restore();
      reseau.lignes.forEach(function(l){
        if(l.m > 1) return; ctx.strokeStyle = "#" + (l.c || "333"); ctx.lineWidth = 4; ctx.beginPath();
        l.s.forEach(function(s, k){ var q = pt(reseau.arrets[s][0], reseau.arrets[s][1]); if(k) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }); ctx.stroke();
      });
      var d = pt(etat.origine[0], etat.origine[1]);
      ctx.fillStyle = "#DB4A39"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(d.x, d.y, 8, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#1E1A19"; ctx.font = "bold 15px Montserrat, Arial, sans-serif";
      ctx.fillText("Ma zone de recherche · départ : " + etat.libelle, 12, taille.y + 24);
      ctx.font = "12px Montserrat, Arial, sans-serif"; ctx.fillStyle = "#3A3533";
      ctx.fillText((etat.voiture ? "Orange : " + etat.km + " km en voiture · " : "") + "Bleu : " + etat.tc + " min en transports Tisséo (estimation) · Kit Alternance Grand Sud · Fond IGN", 12, taille.y + 46);
      try{ cv.toBlob(function(b){ if(b) telecharger("ma-zone-de-recherche.png", b); }); }
      catch(e){ alert("Le téléchargement de l'image n'est pas possible sur ce navigateur. Fais une capture d'écran de la carte."); }
    });

    /* Téléchargement pour Google My Maps (KML) */
    zone.querySelector("[data-kml]").addEventListener("click", function(){
      var x = function(t){ return String(t).replace(/[<>&]/g, function(c){ return {"<":"&lt;",">":"&gt;","&":"&amp;"}[c]; }); };
      var anneau = function(a){ return '<LinearRing><coordinates>' + a.map(function(c){ return c[0] + "," + c[1]; }).join(" ") + '</coordinates></LinearRing>'; };
      var kml = '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Ma zone de recherche</name>'
        + '<Style id="v"><PolyStyle><color>55' + "1e7aee" + '</color></PolyStyle><LineStyle><color>ff1e7aee</color></LineStyle></Style>'
        + '<Placemark><name>Départ : ' + x(etat.libelle) + '</name><Point><coordinates>' + etat.origine[1] + "," + etat.origine[0] + '</coordinates></Point></Placemark>';
      if(etat.voiture) kml += '<Placemark><name>Zone en voiture (' + etat.km + ' km)</name><styleUrl>#v</styleUrl><MultiGeometry>'
        + polygones(etat.voiture).map(function(p){ return '<Polygon><outerBoundaryIs>' + anneau(p[0]) + '</outerBoundaryIs>' + p.slice(1).map(function(t){ return '<innerBoundaryIs>' + anneau(t) + '</innerBoundaryIs>'; }).join("") + '</Polygon>'; }).join("")
        + '</MultiGeometry></Placemark>';
      kml += '<Folder><name>Communes de ma zone</name>' + etat.communes.map(function(c){
        return '<Placemark><name>' + x(c.nom) + '</name><description>' + (c.voiture ? "Dans ma zone en voiture. " : "") + (c.tc !== null ? "Environ " + c.tc + " min en transports Tisséo." : "") + '</description><Point><coordinates>' + c.lo + "," + c.la + '</coordinates></Point></Placemark>';
      }).join("") + '</Folder></Document></kml>';
      telecharger("ma-zone-de-recherche.kml", new Blob([kml], {type:"application/vnd.google-earth.kml+xml"}));
    });
  };

  var COMMUNES = [];
  window.KitZone.charger = function(racine){
    return Promise.all([json(racine + "donnees/tisseo-reseau.json"), json(racine + "donnees/communes.json")]).then(function(r){
      reseau = prepareReseau(r[0]); COMMUNES = r[1];
    });
  };
})();
