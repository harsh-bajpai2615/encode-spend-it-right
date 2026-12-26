import duckdb,numpy as np,pandas as pd,lightgbm as lgb,json,time
t0=time.time(); c=duckdb.connect(); c.execute("set memory_limit='8GB'; set threads=6; attach 'work/model.duckdb' as m (read_only); attach 'work/yt.duckdb' as y (read_only)")
m={q:lgb.Booster(model_file=f'work/q{q}.txt') for q in (10,50,90)}; X=m[50].feature_name(); E={n:lgb.Booster(model_file=f'work/e_{n}.txt') for n in ('ratio','tweedie')}
cats=sorted(c.sql("select distinct cat from m.f").df().cat)
def snap(D):
    # everything here is as it stood on the planning day, for a typical next post of the creator
    d=c.sql(f"""with w as (select * from m.p where up<timestamp '{D}'-interval 30 day and up>=timestamp '{D}'-interval 240 day),
     a as (select channel,count(*) n_past,median(y) med,avg(y) mean,stddev(y) sd,max(y) best,min(y) worst,avg(react) react_past,avg(liked) liked_past,median(dur) dur_past,avg(views) avgv,ln(1+avg(views)) lavg,ln(1+avg(views) filter(up>=timestamp '{D}'-interval 90 day)) lavg60,
       median(y) filter(up>=timestamp '{D}'-interval 90 day) med60,count(*) filter(up>=timestamp '{D}'-interval 90 day) n60,mode(hour(up)) hr,mode(dayofweek(up)) dow from w group by 1 having count(*)>=8),
     p3 as (select channel,count(*) posts30 from m.p where up<timestamp '{D}' and up>=timestamp '{D}'-interval 30 day group by 1),
     s as (select channel,arg_max(subs,dt) subs,arg_max(sub4,dt) sub4,arg_max(view4,dt) view4,arg_max(view12,dt) view12,arg_max(videos,dt) videos from m.wk where dt<timestamp '{D}' and dt>timestamp '{D}'-interval 21 day group by 1),
     r as (select channel,avg(views) real2 from (select channel,views,row_number() over(partition by channel order by up) k from m.p where up>=timestamp '{D}' and up<timestamp '{D}'+interval 31 day) where k<=2 group by 1 having count(*)=2)
     select a.*,p3.posts30,s.* exclude(channel),k.cat,date_diff('day',ch.join_date,timestamp '{D}') age,r.real2 from a join p3 using(channel) join s using(channel) join r using(channel) join y.picked k using(channel) join y.channels ch using(channel)""").df()
    d['cat']=pd.Categorical(d.cat,categories=cats)
    for k in ('subs','sub4','view4','videos'): d['l_'+k]=np.sign(d[k])*np.log1p(d[k].abs())
    d['l_dur']=np.log1p(d.dur_past); d['dur_gap']=0.; d['vps']=d.med-d.l_subs
    for q in m: d[f'p{q}']=np.expm1(m[q].predict(d[X]))
    sg=(np.log1p(d.p90)-np.log1p(d.p10))/2.563; d['smear']=d.p50*np.exp(sg**2/2)
    for n in E: d[n]=E[n].predict(d[E[n].feature_name()])*(np.exp(d.lavg) if n=='ratio' else 1000)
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
        for k in range(30):
            u=z.sample(min(150,len(z)),random_state=int(rng.integers(1e9))).reset_index(drop=True)
            r=dict(D=D,cat=cat)
            for n,sc in [(n,u[n]/u.price) for n in ('p50','smear','ratio','tweedie','avgv')]+[('mix',np.sqrt(u.ratio*u.tweedie)/u.price),('most_followed',u.subs)]:
                r[n],r[n+'_n'],r[n+'_spent']=plan(u,sc)
            rows.append(r)
r=pd.DataFrame(rows); print(len(d),len(r))
for n in ('p50','smear','ratio','tweedie','mix','avgv'): print(n,int(r[n].mean()),int(r[n].median()),'x followed',round((r[n]/r.most_followed).median(),2),'vs own average',round((r[n]/r.avgv).median(),3),round((r[n]>r.avgv).mean(),3))
o={n:dict(times_followed=round(float((r[n]/r.most_followed).median()),2),wins_followed=round(float((r[n]>r.most_followed).mean()),3),times_own_average=round(float((r[n]/r.avgv).median()),3),wins_own_average=round(float((r[n]>r.avgv).mean()),3),median_views=int(r[n].median())) for n in ('ratio','p50','avgv','most_followed')}
o['ratio_by_date']={D:[round(float((g.ratio/g.most_followed).median()),2),round(float((g.ratio/g.avgv).median()),3)] for D,g in r.groupby('D')}
o['plans']=len(r); json.dump(o,open('work/score3.json','w'),indent=1); print(json.dumps(o))
