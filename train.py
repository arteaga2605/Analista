# train.py
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score
import joblib

# Lee el CSV que genera Node
df = pd.read_csv('trades.csv', names=['timestamp','symbol','signal','entry','sl','tp','side','tp_pips','sl_pips','result'])

# Convierte resultados
df['target'] = df['result'].apply(lambda x: 1 if x == 'WIN' else 0)

# Features (ejemplo simple)
df['atr_pct'] = (df['tp_pips'] + df['sl_pips']) / 2 / df['entry']
df['hour'] = pd.to_datetime(df['timestamp']).dt.hour
X = df[['atr_pct','hour']]
y = df['target']

X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.3, random_state=42)
model = LogisticRegression()
model.fit(X_train, y_train)
pred = model.predict(X_test)
print('Precisión:', accuracy_score(y_test, pred))
joblib.dump(model, 'ichimoku_model.pkl')