"""Régénère donnees/tisseo-reseau.json pour la page « Ma zone de recherche ».
1. Télécharger le GTFS Tisséo : https://data.toulouse-metropole.fr/explore/dataset/tisseo-gtfs/ (fichier Tisseo_GTFS.zip) et le dézipper dans /tmp/gtfs/
2. Mettre dans DATE un mardi de période scolaire couvert par le GTFS (AAAAMMJJ)
3. Lancer : python3 outils/tisseo-reseau.py  puis copier /tmp/prep/tisseo-reseau.json dans donnees/
Le fichier garde, pour chaque ligne partant entre 6 h 30 et 9 h 30, l'ordre des arrêts, le temps médian entre arrêts et l'intervalle médian entre deux passages.
"""
import csv, json, statistics, collections, math, sys
G='/tmp/gtfs/'
DATE='20261215'
svc={r['service_id'] for r in csv.DictReader(open(G+'calendar_dates.txt')) if r['date']==DATE and r['exception_type']=='1'}
routes={r['route_id']:r for r in csv.DictReader(open(G+'routes.txt'))}
trips={}
for r in csv.DictReader(open(G+'trips.txt')):
    if r['service_id'] in svc: trips[r['trip_id']]=r
stops={r['stop_id']:r for r in csv.DictReader(open(G+'stops.txt'))}
def parent(sid):
    s=stops[sid]; return s['parent_station'] or sid
def sec(t):
    h,m,s=map(int,t.split(':')); return h*3600+m*60+s
st=collections.defaultdict(list)
for r in csv.DictReader(open(G+'stop_times.txt')):
    if r['trip_id'] in trips: st[r['trip_id']].append((int(r['stop_sequence']),sec(r['departure_time']),parent(r['stop_id'])))
# group trips by route + stop pattern
pat=collections.defaultdict(list)
for tid,l in st.items():
    l.sort(); seq=tuple(x[2] for x in l)
    t0=l[0][1]
    if not (6.5*3600<=t0<=9.5*3600): continue
    pat[(trips[tid]['route_id'],seq)].append([x[1] for x in l])
# keep patterns with >=2 trips in window; compute median cumulative times & headway
lines=[]
used=set()
for (rid,seq),tl in pat.items():
    if len(tl)<2: continue
    tl.sort()
    n=len(seq)
    cum=[round(statistics.median(t[i]-t[0] for t in tl)/60,1) for i in range(n)]
    deps=[t[0] for t in tl]
    hw=statistics.median([b-a for a,b in zip(deps,deps[1:])])/60
    r=routes[rid]
    lines.append({'n':r['route_short_name'],'c':r['route_color'],'m':int(r['route_type']),'h':round(hw,1),'s':list(seq),'t':cum})
    used.update(seq)
# dedupe: same route + same seq handled; keep
ids=sorted(used); idx={s:i for i,s in enumerate(ids)}
S=[[round(float(stops[s]['stop_lat']),5),round(float(stops[s]['stop_lon']),5),stops[s]['stop_name']] for s in ids]
for l in lines: l['s']=[idx[s] for s in l['s']]
json.dump({'date':DATE,'arrets':S,'lignes':lines},open('/tmp/prep/tisseo-reseau.json','w'),ensure_ascii=False,separators=(',',':'))
print(len(S),len(lines))
