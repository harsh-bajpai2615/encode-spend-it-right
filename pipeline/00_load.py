import duckdb, pyarrow.dataset as ds, time
t=time.time(); c=duckdb.connect('work/yt.duckdb'); c.execute("set memory_limit='9GB'; set threads=8; set temp_directory='work/tmp'")
c.execute("create or replace table channels as select * from read_csv('data/raw/df_channels_en.tsv.gz',delim='\t',header=true)")
print(c.sql("select * from channels limit 3")); print(c.sql("select category_cc,count(*) n,median(subscribers_cc)::int subs from channels group by 1 order by 2 desc"))
c.execute("create or replace table ts as select * from read_csv('data/raw/df_timeseries_en.tsv.gz',delim='\t',header=true)")
print(c.sql("select * from ts limit 3")); print(c.sql("select count(*),min(datetime),max(datetime),count(distinct channel) from ts")); print(time.time()-t)
