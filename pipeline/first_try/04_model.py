import duckdb,numpy as np,lightgbm as lgb,json,time
t=time.time(); c=duckdb.connect('work/model.duckdb',read_only=True)
d=c.sql("select * from f").df(); d['cat']=d.cat.astype('category')
for k in ('subs','sub4','view4','videos'): d['l_'+k]=np.sign(d[k])*np.log1p(d[k].abs())
d['l_dur']=np.log1p(d.dur); d['dur_gap']=d.l_dur-np.log1p(d.dur_past); d['vps']=d.med-d.l_subs
X=['med','mean','sd','best','worst','med60','n60','n_past','posts30','react_past','liked_past','l_dur','dur_gap','l_subs','l_sub4','l_view4','view12','l_videos','age','hr','dow','cat','vps']
tr=d[d.up<'2019-04-01']; ca=d[(d.up>='2019-04-01')&(d.up<'2019-05-01')]; te=d[d.up>='2019-05-01']
print(len(tr),len(ca),len(te),'new channels in test',len(set(te.channel)-set(tr.channel)))
fit=tr[tr.up<'2019-03-01']; va=tr[tr.up>='2019-03-01'].sample(60000,random_state=1); fit=fit.sample(min(len(fit),500000),random_state=1)
P=dict(learning_rate=.06,num_leaves=95,min_data_in_leaf=200,feature_fraction=.7,bagging_fraction=.7,bagging_freq=1,num_threads=8,verbose=-1,seed=7)
ds=lgb.Dataset(fit[X],fit.y,free_raw_data=False); dv=lgb.Dataset(va[X],va.y,reference=ds)
m={}
for q in (.1,.5,.9):
    m[q]=lgb.train({**P,'objective':'quantile','alpha':q},ds,600,[dv],callbacks=[lgb.early_stopping(30,verbose=False)]); m[q].save_model(f'work/q{int(q*100)}.txt'); print(q,m[q].best_iteration,round(time.time()-t))
pr=lambda z:{q:m[q].predict(z[X]) for q in m}
a=pr(ca); w=np.maximum(a[.1]-ca.y,ca.y-a[.9]); pad=float(np.quantile(w,.8)); b=pr(te)
lo,hi=b[.1]-pad,b[.9]+pad
base1=te.med; r=(fit.y-fit.l_subs).groupby(fit.cat,observed=True).median(); base2=te.l_subs+te.cat.map(r).astype(float)
S=lambda p:dict(mae_log=round(float(np.abs(te.y-p).mean()),4),typical_times_off=round(float(np.exp(np.median(np.abs(te.y-p)))),2),r2=round(float(1-((te.y-p)**2).sum()/((te.y-te.y.mean())**2).sum()),4),within2x=round(float((np.abs(te.y-p)<np.log(2)).mean()),3))
out=dict(rows=[len(fit),len(ca),len(te)],pad=round(pad,4),model=S(b[.5]),own_recent_median=S(base1),followers_x_category=S(base2),cover80=round(float(((te.y>=lo)&(te.y<=hi)).mean()),4),width_times=round(float(np.exp(np.median(hi-lo))),1))
mo=te.up.dt.month; out['cover_by_month']={int(k):round(float(((te.y>=lo)&(te.y<=hi))[mo==k].mean()),3) for k in (5,6,7)}
out['cover_by_cat']={k:round(float(((te.y>=lo)&(te.y<=hi))[te.cat==k].mean()),3) for k in te.cat.cat.categories}
g=m[.5].feature_importance('gain'); out['top']=[(X[i],round(float(g[i]/g.sum()),3)) for i in np.argsort(-g)[:8]]
json.dump(out,open('work/score1.json','w'),indent=1); print(json.dumps(out,indent=1)); print(round(time.time()-t))
