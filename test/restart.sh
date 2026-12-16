#!/bin/bash
PIDS=$(ps -eo pid,args | grep "[n]ode src/server.js" | awk '{print $1}')
[ -n "$PIDS" ] && kill -9 $PIDS 2>/dev/null
sleep 0.6
cd "$(dirname "$0")/.."
nohup node src/server.js > /tmp/srv.log 2>&1 &
for i in $(seq 1 25); do
  curl -s -m 1 localhost:3000/health >/dev/null 2>&1 && { echo "sunucu hazir"; exit 0; }
  sleep 0.3
done
echo "sunucu acilmadi"; exit 1
