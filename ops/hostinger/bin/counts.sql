select 'tables_in_chat', count(*) from information_schema.tables where table_schema='chat' and table_type='BASE TABLE';
select table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text::bigint
  from information_schema.tables where table_schema='chat' and table_type='BASE TABLE' order by table_name;
