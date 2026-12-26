import duckdb,time
t=time.time(); c=duckdb.connect('work/model.duckdb'); c.execute("set memory_limit='8GB'; set threads=6; set temp_directory='work/tmp'; attach if not exists 'work/yt.duckdb' as y (read_only)")
# what a brand could know on the upload day: posts at least 30 days old, and the last weekly count before the upload
c.execute("""create or replace table p as select display_id,channel,up::timestamp up,dur,ln(1+views) y,views,(coalesce(likes,0)+coalesce(dislikes,0))/(views+50) react,coalesce(likes,0)/(coalesce(likes,0)+coalesce(dislikes,0)+5) liked
 from y.vids where views is not null and dur>0""")
c.execute("""create or replace table past as select *, 
 count(*) over w n_past, median(y) over w med, avg(y) over w mean, stddev(y) over w sd, ln(1+avg(views) over w) lavg, ln(1+avg(views) over w2) lavg60, max(y) over w best, min(y) over w worst, avg(react) over w react_past, avg(liked) over w liked_past, median(dur) over w dur_past,
 median(y) over w2 med60, count(*) over w2 n60, count(*) over w3 posts30
 from p window w as (partition by channel order by up range between interval 240 days preceding and interval 30 days preceding),
 w2 as (partition by channel order by up range between interval 90 days preceding and interval 30 days preceding),
 w3 as (partition by channel order by up range between interval 30 days preceding and interval 1 second preceding)""")
c.execute("""create or replace table wk as select channel,datetime dt,subs,subs-lag(subs,4) over q sub4,views-lag(views,4) over q view4,videos,ln(1+greatest(views-lag(views,12) over q,0)) view12
 from y.ts where channel in (select channel from y.picked) and datetime>='2018-01-01' window q as (partition by channel order by datetime)""")
c.execute("""create or replace table f as select a.*, w.subs,w.sub4,w.view4,w.view12,w.videos,date_diff('day',w.dt,a.up) stale,k.cat,date_diff('day',ch.join_date,a.up) age,hour(a.up) hr,dayofweek(a.up) dow
 from (select * from past where up>='2018-10-01' and up<'2019-08-01' and n_past>=5) a asof join wk w on a.channel=w.channel and a.up>w.dt
 join y.picked k on k.channel=a.channel join y.channels ch on ch.channel=a.channel""")
print(c.sql("select count(*),count(distinct channel),min(up),max(up),max(stale),min(stale),avg((sub4 is null)::int) from f")); print(time.time()-t)
