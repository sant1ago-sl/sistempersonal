"""Hace de celular: manda los cuadros de un video al servidor como si fueran la cámara en vivo (10 por segundo)."""
import json, sys, time, urllib.request
import cv2
base, video, correo, clave = sys.argv[1:5]
def pedir(ruta, cuerpo, tipo, token=None):
    r = urllib.request.Request(base + ruta, data=cuerpo, method='POST', headers={'Content-Type': tipo})
    if token: r.add_header('Authorization', 'Bearer ' + token)
    return urllib.request.urlopen(r, timeout=5).read()
token = json.loads(pedir('/api/login', json.dumps({'correo': correo, 'clave': clave}).encode(), 'application/json'))['token']
cap = cv2.VideoCapture(video); n = 0; ultimo = None
while True:
    ok, fr = cap.read()
    if not ok: break
    if n % 3 == 0:
        ultimo = cv2.imencode('.jpg', fr, [cv2.IMWRITE_JPEG_QUALITY, 70])[1].tobytes()
        pedir('/api/camara-en-vivo', ultimo, 'image/jpeg', token); time.sleep(0.1)
    n += 1
while True:  # el celular sigue enviando el último cuadro (la persona sigue en el suelo)
    pedir('/api/camara-en-vivo', ultimo, 'image/jpeg', token); time.sleep(0.1)
