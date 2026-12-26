import duckdb,numpy as np,pandas as pd,lightgbm as lgb,json,time
t0=time.time(); c=duckdb.connect(); c.execute("set memory_limit='8GB'; set threads=6; attach 'work/model.duckdb' as m (read_only); attach 'work/yt.duckdb' as y (read_only)")
m={q:lgb.Booster(model_file=f'work/q{q}.txt') for q in (10,50,90)}; X=m[50].feature_name()
cats=sorted(c.sql("select distinct cat from m.f").df().cat)
def snap(D):
    # everything here is as it stood on the planning day, for a typical next post of the creator
    d=c.sql(f"""with w as (select * from m.p where up<timestamp '{D}'-interval 30 day and up>=timestamp '{D}'-interval 240 day),
     a as (select channel,count(*) n_past,median(y) med,avg(y) mean,stddev(y) sd,max(y) best,min(y) worst,avg(react) react_past,avg(liked) liked_past,median(dur) dur_past,avg(views) avgv,
       median(y) filter(up>=timestamp '{D}'-interval 90 day) med60,count(*) filter(up>=timestamp '{D}'-interval 90 day) n60,mode(hour(up)) hr,mode(dayofweek(up)) dow from w group by 1 having count(*)>=8),
     p3 as (select channel,count(*) posts30 from m.p where up<timestamp '{D}' and up>=timestamp '{D}'-interval 30 day group by 1),
     s as (select channel,arg_max(subs,dt) subs,arg_max(sub4,dt) sub4,arg_max(view4,dt) view4,arg_max(view12,dt) view12,arg_max(videos,dt) videos from m.wk where dt<timestamp '{D}' and dt>timestamp '{D}'-interval 21 day group by 1),
     r as (select channel,avg(views) real2 from (select channel,views,row_number() over(partition by channel order by up) k from m.p where up>=timestamp '{D}' and up<timestamp '{D}'+interval 31 day) where k<=2 group by 1 having count(*)=2)
     select a.*,p3.posts30,s.* exclude(channel),k.cat,date_diff('day',ch.join_date,timestamp '{D}') age,r.real2 from a join p3 using(channel) join s using(channel) join r using(channel) join y.picked k using(channel) join y.channels ch using(channel)""").df()
    d['cat']=pd.Categorical(d.cat,categories=cats)
    for k in ('subs','sub4','view4','videos'): d['l_'+k]=np.sign(d[k])*np.log1p(d[k].abs())
    d['l_dur']=np.log1p(d.dur_past); d['dur_gap']=0.; d['vps']=d.med-d.l_subs
    for q in m: d[f'p{q}']=np.expm1(m[q].predict(d[X]))
    d['price']=(40*d.subs**.6).round(-2)       # assumed fee for one post
    return d
def plan(d,score,B=1_000_000,cap=.25):
    left=B; got=0.; n=0
    for i in score.sort_values(ascending=False).index:
        cost=2*d.price[i]
        if cost<=min(left,cap*B): left-=cost; got+=2*d.real2[i]; n+=1
        if left<20000: break
    return got,n,B-left
rng=np.random.default_rng(5); rows=[]
for D in ('2019-05-01','2019-06-01','2019-07-01'):
    d=snap(D)
    for cat in cats:
        z=d[d.cat==cat]
        for k in range(12):
            u=z.sample(min(150,len(z)),random_state=int(rng.integers(1e9))).reset_index(drop=True)
            r=dict(D=D,cat=cat)
            for n,sc in (('model',u.p50/u.price),('model_careful',u.p10/u.price),('own_average',u.avgv/u.price),('own_median',np.expm1(u.med)/u.price),('most_followed',u.subs)):
                r[n],r[n+'_n'],r[n+'_spent']=plan(u,sc)
            rows.append(r)
r=pd.DataFrame(rows); r.to_csv('work/picks.csv',index=False); print(len(d),'creators on the last date;',len(r),'plans')
o={}
for n in ('model','model_careful','own_average','own_median'):
    q=r[n]/r.most_followed; o[n]=dict(median_views=int(r[n].median()),times_most_followed=round(float(q.median()),2),wins=round(float((q>1).mean()),3),creators=float(r[n+'_n'].median()),spent=int(r[n+'_spent'].median()))
o['most_followed']=dict(median_views=int(r.most_followed.median()),creators=float(r.most_followed_n.median()),spent=int(r.most_followed_spent.median()))
for n in ('own_average','own_median'): q=r.model/r[n]; o['model_vs_'+n]=[round(float(q.median()),3),round(float((q>1).mean()),3)]
o['by_date']={D:round(float((g.model/g.most_followed).median()),2) for D,g in r.groupby('D')}
json.dump(o,open('work/score2.json','w'),indent=1); print(json.dumps(o,indent=1),round(time.time()-t0))
