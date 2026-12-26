import duckdb, pyarrow.dataset as ds, time
t=time.time(); c=duckdb.connect('work/yt.duckdb'); c.execute("set memory_limit='10GB'; set threads=8; set temp_directory='work/tmp'")
v=ds.dataset('data/raw/yt_metadata_helper.feather',format='feather')
# weekly history known before the plan date decides who is in, so nothing after it leaks into the choice
c.execute("""create or replace table pool as
 select t.channel, any_value(ch.category_cc) cat, arg_max(t.subs,t.datetime) subs, sum(t.delta_videos) posts
 from ts t join channels ch using(channel)
 where t.datetime between '2018-10-01' and '2019-03-31' group by 1
 having count(*)>=20 and posts between 12 and 400 and subs between 10000 and 2000000""")
print(c.sql("select cat,count(*) n,median(subs)::int subs,median(posts)::int posts from pool group by 1 order by 2 desc"))
c.execute("""create or replace table picked as select * from (
 select *,row_number() over(partition by cat order by md5(channel||'vagabonds')) r from pool
 where cat in ('Howto & Style','People & Blogs','Education','Science & Technology','Travel & Events','Sports','Pets & Animals','Autos & Vehicles','Gaming','Entertainment','Comedy')) where r<=1500""")
print(c.sql("select count(*),sum(posts) from picked"))
c.execute("""create or replace table vids as select display_id,channel_id channel,upload_date up,duration dur,view_count views,like_count likes,dislike_count dislikes,categories cat
 from v where upload_date>='2018-01-01' and channel_id in (select channel from picked)""")
print(c.sql("select count(*),count(distinct channel),min(up),max(up),median(views),sum((views is null)::int),sum((likes is null)::int) from vids"))
print(c.sql("select date_trunc('month',up) m,count(*) n,median(views)::int med from vids group by 1 order by 1"))
open('work/channels.txt','w').write('\n'.join(r[0] for r in c.sql("select channel from picked").fetchall())); print(time.time()-t)
