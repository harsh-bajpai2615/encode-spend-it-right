import duckdb,numpy as np,lightgbm as lgb,time
t=time.time(); c=duckdb.connect('work/model.duckdb',read_only=True)
d=c.sql("select * from f where up<'2019-04-01'").df(); d['cat']=d.cat.astype('category')
for k in ('subs','sub4','view4','videos'): d['l_'+k]=np.sign(d[k])*np.log1p(d[k].abs())
d['l_dur']=np.log1p(d.dur); d['dur_gap']=d.l_dur-np.log1p(d.dur_past); d['vps']=d.med-d.l_subs
X=['med','mean','sd','best','worst','lavg','lavg60','med60','n60','n_past','posts30','react_past','liked_past','l_dur','dur_gap','l_subs','l_sub4','l_view4','view12','l_videos','age','hr','dow','cat','vps']
fit=d[d.up<'2019-03-01'].sample(500000,random_state=1); va=d[d.up>='2019-03-01'].sample(60000,random_state=1)
P=dict(learning_rate=.05,num_leaves=63,min_data_in_leaf=400,feature_fraction=.7,bagging_fraction=.7,bagging_freq=1,num_threads=4,verbose=-1,seed=7)
import sys
# views relative to the creator's own average, so one giant channel does not decide the fit
for name,o,y,w in (('ratio',{'objective':'tweedie','tweedie_variance_power':1.6},lambda z:np.minimum(z.views/np.exp(z.lavg),30),None),('tweedie',{'objective':'tweedie','tweedie_variance_power':1.7},lambda z:z.views/1000,None)):
    b=lgb.train({**P,**o},lgb.Dataset(fit[X],y(fit)),500,[lgb.Dataset(va[X],y(va))],callbacks=[lgb.early_stopping(30,verbose=False)]); b.save_model(f'work/e_{name}.txt'); print(name,b.best_iteration,round(time.time()-t))
