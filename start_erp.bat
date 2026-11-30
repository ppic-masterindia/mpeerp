cd C:\ERP

start cmd /k python app.py

timeout /t 10

start cmd /k cloudflared tunnel --url http://localhost:5000