#!/usr/bin/env python3
"""Casos de API de la versión corregida de Casita (ingreso real, contactos con confirmación).

Uso:  python3 -I 21.83-guion-version-corregida.py <base> <registro del servidor> [modo]
  modo "desarrollo" (por defecto): corrida completa, con NODE_ENV=development y sin proveedor de correo.
  modo "entre-sitios": solo la cookie, con CROSS_SITE_COOKIE=true.
  modo "produccion": solo las puertas de desarrollo, con NODE_ENV=production.
El link de ingreso no llega por correo: el servidor lo escribe en su registro y el guion lo lee de ahí.
Los correos son inventados al azar en cada corrida. No se guarda ningún token.
Cada línea: ID | paso | esperado | obtenido | PASA, FALLA o DATO (sin esperado definido).
"""
import json, random, re, sys, time, urllib.error, urllib.request, uuid

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000"
REGISTRO = sys.argv[2] if len(sys.argv) > 2 else "servidor.log"
MODO = sys.argv[3] if len(sys.argv) > 3 else "desarrollo"
CORRIDA = random.randint(100000, 999999)
ORIGEN = "http://localhost:5173"
cuenta = {"PASA": 0, "FALLA": 0, "DATO": 0}
VISTOS = set()  # links ya leídos del registro: evita tomar el anterior si el nuevo todavía no se escribió


def llamar(metodo, ruta, cuerpo=None, cookie=None, cabeceras=None):
    datos = json.dumps(cuerpo).encode() if cuerpo is not None else None
    req = urllib.request.Request(BASE + ruta, method=metodo, data=datos)
    req.add_header("Content-Type", "application/json")
    if cookie:
        req.add_header("Cookie", cookie)
    for k, v in (cabeceras or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            c, b, h = r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        c, b, h = e.code, e.read(), e.headers
    try:
        return c, (json.loads(b) if b else {}), h
    except ValueError:
        return c, {"error": b[:160].decode(errors="replace")}, h


def err(r):
    return (r.get("error") or "") if isinstance(r, dict) else ""


def ver(caso, paso, esperado, obtenido, ok):
    estado = "DATO" if ok is None else ("PASA" if ok else "FALLA")
    cuenta[estado] += 1
    limpio = re.sub(r"[A-Za-z0-9_-]{43}", "[token]", str(obtenido))[:300]
    print(f"{caso} | {paso} | esperado: {esperado} | obtenido: {limpio} | {estado}", flush=True)


def correo(nombre):
    return f"qa.{nombre}.{CORRIDA}@casita.invalid"


def token_del_registro(direccion, clave):
    """Último link que el servidor escribió para esa dirección y que el guion todavía no usó."""
    for _ in range(20):
        hallado = None
        with open(REGISTRO, encoding="utf-8", errors="replace") as f:
            for linea in f:
                if f"Email para {direccion}" in linea:
                    m = re.search(clave + r"=([A-Za-z0-9_-]+)", linea)
                    if m:
                        hallado = m.group(1)
        if hallado and hallado not in VISTOS:
            VISTOS.add(hallado)
            return hallado
        time.sleep(0.25)
    return ""


def cookie_de(h):
    crudo = h.get("Set-Cookie") or ""
    return crudo.split(";")[0], crudo


def ingresar(direccion):
    c, r, _ = llamar("POST", "/auth/magic/request", {"email": direccion})
    if c != 200:
        raise RuntimeError(f"no se pudo pedir el link de {direccion}: {c} {err(r)}")
    c, r, h = llamar("POST", "/auth/magic/verify", {"token": token_del_registro(direccion, "login_token")})
    if c != 200:
        raise RuntimeError(f"no se pudo ingresar como {direccion}: {c} {err(r)}")
    return r, cookie_de(h)[0]


def contacto(cookie, direccion):
    _, lista, _ = llamar("GET", "/contacts", cookie=cookie)
    return next((x for x in lista if x.get("email") == direccion), None)


def bloque(nombre, f):
    try:
        f()
    except Exception as x:  # un bloque que falla no corta la corrida
        cuenta["FALLA"] += 1
        print(f"{nombre} | ERROR DEL GUION: {type(x).__name__}: {str(x)[:300]} | FALLA", flush=True)


E = {}  # datos compartidos entre bloques


def ingreso():
    a = correo("ana")
    c, r, _ = llamar("GET", "/auth/config")
    ver("VC-AUT-01", "Consultar los métodos de ingreso", "200", f"{c} {r}", c == 200)
    c, r, _ = llamar("POST", "/auth/magic/request", {"email": "sin-arroba"})
    ver("VC-AUT-02", "Pedir el link con un correo mal escrito", "400", f"{c} {err(r)}", c == 400)
    c1, r1, _ = llamar("POST", "/auth/magic/request", {"email": a})
    c2, r2, _ = llamar("POST", "/auth/magic/request", {"email": correo("nadie")})
    ver("VC-AUT-03", "Pedir el link para una cuenta nueva y para otra dirección", "la misma respuesta en los dos casos",
        f"{c1} {r1} / {c2} {r2}", c1 == 200 and (c1, r1) == (c2, r2))
    tok = token_del_registro(a, "login_token")
    c, r, h = llamar("POST", "/auth/magic/verify", {"token": tok})
    ck, crudo = cookie_de(h)
    ver("VC-AUT-04", "Canjear el link", "200 y cookie de sesión HttpOnly y SameSite=Lax",
        f"{c} {re.sub(r'=[^;]+', '=[valor]', crudo, 1)}", c == 200 and "HttpOnly" in crudo and "SameSite=Lax" in crudo)
    E["ana"], E["ck_ana"] = r, ck
    c, r, _ = llamar("POST", "/auth/magic/verify", {"token": tok})
    ver("VC-AUT-05", "Canjear el mismo link por segunda vez", "400", f"{c} {err(r)}", c == 400)
    c, r, _ = llamar("GET", "/me", cookie=ck)
    ver("VC-AUT-06", "Consultar el perfil con la sesión", "200 con el correo de la cuenta", f"{c} {r.get('email')}",
        c == 200 and r.get("email") == a)
    c, r, _ = llamar("GET", "/me")
    ver("VC-AUT-07", "Consultar el perfil sin sesión", "401", f"{c} {err(r)}", c == 401)
    c, r, _ = llamar("GET", "/me", cabeceras={"x-user-id": str(uuid.uuid4())})
    ver("VC-AUT-08", "Consultar el perfil con x-user-id de un usuario inexistente", "401", f"{c} {err(r)}", c == 401)
    c, r, _ = llamar("GET", "/me", cabeceras={"x-user-id": E["ana"]["id"]})
    ver("VC-AUT-09", "Consultar el perfil solo con x-user-id de una cuenta real, sin sesión (modo desarrollo)",
        "sin esperado: puerta de desarrollo", f"{c} {r.get('email') or err(r)}", None)
    c, r, _ = llamar("PATCH", "/me", {"nombre": "Otro"}, cookie=ck, cabeceras={"Origin": "https://otro-sitio.invalid"})
    ver("VC-AUT-10", "Cambiar el perfil con la sesión desde otro origen", "403", f"{c} {err(r)}", c == 403)
    c, r, _ = llamar("PATCH", "/me", {"nombre": "   "}, cookie=ck, cabeceras={"Origin": ORIGEN})
    ver("VC-AUT-11", "Cambiar el nombre por tres espacios", "400", f"{c} {err(r)}", c == 400)
    c, r, _ = llamar("PATCH", "/me", {"avatar_url": "javascript:alert(1)"}, cookie=ck)
    ver("VC-AUT-12", "Guardar como foto una dirección que empieza con javascript:", "sin esperado definido",
        f"{c} {r.get('avatar_url') or err(r)}", None)
    llamar("PATCH", "/me", {"avatar_url": ""}, cookie=ck)


def sesiones():
    a = correo("ana")
    _, ck2 = ingresar(a)
    c, _, h = llamar("POST", "/auth/logout", cookie=ck2)
    c2, r2, _ = llamar("GET", "/me", cookie=ck2)
    ver("VC-AUT-13", "Cerrar la sesión y volver a usar la cookie", "200 y después 401", f"{c} / {c2} {err(r2)}",
        c == 200 and c2 == 401)
    _, ck3 = ingresar(a)
    c, _, _ = llamar("POST", "/auth/logout-all", cookie=ck3)
    c2, _, _ = llamar("GET", "/me", cookie=E["ck_ana"])
    ver("VC-AUT-14", "Cerrar todas las sesiones desde un dispositivo", "la otra sesión deja de servir (401)",
        f"{c} / {c2}", c == 200 and c2 == 401)
    E["ana"], E["ck_ana"] = ingresar(a)
    lento = correo("tope")
    codigos = [llamar("POST", "/auth/magic/request", {"email": lento})[0] for _ in range(6)]
    ver("VC-AUT-15", "Pedir seis links seguidos para la misma dirección", "cinco 200 y el sexto 429", codigos,
        codigos == [200] * 5 + [429])


def contactos():
    a, b, c_ = correo("ana"), correo("beto"), correo("caro")
    E["beto"], E["ck_beto"] = ingresar(b)
    E["caro"], E["ck_caro"] = ingresar(c_)
    A, B, C = E["ck_ana"], E["ck_beto"], E["ck_caro"]
    ida, idb = E["ana"]["id"], E["beto"]["id"]

    c, r, _ = llamar("POST", "/contacts/import", {"contacts": [{"nombre": "Yo", "email": a}, {"nombre": "Nada"}]}, cookie=A)
    ver("VC-CON-01", "Importar el propio correo y un contacto sin correo ni teléfono", "200 con dos inválidos",
        f"{c} {r}", c == 200 and r.get("invalidos") == 2 and r.get("importados") == 0)
    c, r, _ = llamar("POST", "/contacts/import", {"contacts": [{"nombre": "Beto", "email": b.upper()}]}, cookie=A)
    ver("VC-CON-02", "Ana agrega a Beto por correo", "200, uno pendiente y ninguno vinculado", f"{c} {r}",
        c == 200 and r.get("pendientes") == 1 and r.get("vinculados") == 0)
    c, r, _ = llamar("POST", "/contacts/import", {"contacts": [{"nombre": "Fantasma", "email": correo("fantasma")}]}, cookie=A)
    x, y = contacto(A, b), contacto(A, correo("fantasma"))
    ver("VC-CON-03", "Comparar el contacto de una cuenta que existe con el de una que no", "el mismo estado en los dos",
        f"{x and x['estado']} / {y and y['estado']}", bool(x and y) and x["estado"] == y["estado"] == "invited")
    c, r, _ = llamar("POST", f"/conversations/direct/{idb}", cookie=A)
    ver("VC-CON-04", "Ana abre un chat con Beto antes de que acepte", "403", f"{c} {err(r)}", c == 403)
    c, r, _ = llamar("POST", "/tasks", {"titulo": "Prueba", "assignee_user_id": idb}, cookie=A)
    ver("VC-CON-05", "Ana le delega una tarea a Beto antes de que acepte", "403", f"{c} {err(r)}", c == 403)
    c, r, _ = llamar("POST", "/groups", {"nombre": f"Previo {CORRIDA}", "memberIds": [idb]}, cookie=A)
    ver("VC-CON-06", "Ana crea un grupo con Beto antes de que acepte", "201 con un solo miembro", f"{c} miembros={r.get('miembros')}",
        c == 201 and r.get("miembros") == 1)
    _, pedidos, _ = llamar("GET", "/contacts/requests", cookie=B)
    ver("VC-CON-07", "Beto consulta sus solicitudes", "una, de Ana", [p.get("de_email") for p in pedidos],
        len(pedidos) == 1 and pedidos[0].get("de_email") == a)
    sol = pedidos[0]["id"] if pedidos else str(uuid.uuid4())
    c, r, _ = llamar("POST", f"/contacts/requests/{sol}/accept", cookie=C)
    ver("VC-CON-08", "Caro acepta la solicitud dirigida a Beto", "404", f"{c} {err(r)}", c == 404)
    c, r, _ = llamar("POST", f"/contacts/requests/{sol}/accept", cookie=B)
    x, y = contacto(A, b), contacto(B, a)
    ver("VC-CON-09", "Beto acepta", "200 y los dos quedan vinculados", f"{c} {x and x['estado']} / {y and y['estado']}",
        c == 200 and bool(x and y) and x["estado"] == y["estado"] == "linked")
    c, r, _ = llamar("POST", f"/conversations/direct/{idb}", cookie=A)
    E["conv"] = r.get("id")
    ver("VC-CON-10", "Ana abre el chat con Beto", "200 con el identificador", f"{c} {'id' in r}", c == 200 and "id" in r)
    c, r, _ = llamar("POST", f"/conversations/{E['conv']}/messages", {"texto": "Hola"}, cookie=A)
    c2, lista, _ = llamar("GET", f"/conversations/{E['conv']}/messages", cookie=B)
    ver("VC-CON-11", "Ana escribe y Beto lee", "201 y el mensaje aparece", f"{c} / {c2} {[m.get('texto') for m in lista]}",
        c == 201 and c2 == 200 and [m.get("texto") for m in lista] == ["Hola"])
    c, r, _ = llamar("GET", f"/conversations/{E['conv']}/messages", cookie=C)
    c2, r2, _ = llamar("POST", f"/conversations/{E['conv']}/messages", {"texto": "Intrusa"}, cookie=C)
    c3, r3, _ = llamar("POST", f"/conversations/{E['conv']}/read", cookie=C)
    ver("VC-CON-12", "Caro lee, escribe y marca como leído el chat de Ana y Beto", "404 en los tres", f"{c} / {c2} / {c3}",
        (c, c2, c3) == (404, 404, 404))
    c, r, _ = llamar("POST", "/tasks", {"titulo": f"Tarea {CORRIDA}", "assignee_user_id": idb}, cookie=A)
    ver("VC-CON-13", "Ana le delega una tarea a Beto", "201", f"{c} {err(r)}", c == 201)
    c, r, _ = llamar("POST", "/groups", {"nombre": f"Juntos {CORRIDA}", "memberIds": [idb]}, cookie=A)
    E["grupo"] = r
    ver("VC-CON-14", "Ana crea un grupo con Beto", "201 con dos miembros", f"{c} miembros={r.get('miembros')}",
        c == 201 and r.get("miembros") == 2)
    c, r, _ = llamar("DELETE", f"/contacts/{contacto(A, b)['id']}", cookie=C)
    ver("VC-CON-15", "Caro borra un contacto de la libreta de Ana", "404", f"{c} {err(r)}", c == 404)


def desvincular():
    a, b = correo("ana"), correo("beto")
    A, B = E["ck_ana"], E["ck_beto"]
    ida, idb = E["ana"]["id"], E["beto"]["id"]
    # Dos tareas directas de Ana para Beto, delegadas mientras siguen vinculados.
    _, t1, _ = llamar("POST", "/tasks", {"titulo": f"Aviso uno {CORRIDA}", "assignee_user_id": idb}, cookie=A)
    _, t2, _ = llamar("POST", "/tasks", {"titulo": f"Aviso dos {CORRIDA}", "assignee_user_id": idb}, cookie=A)

    def mensajes():
        _, lista, _ = llamar("GET", f"/conversations/{E['conv']}/messages", cookie=A)
        return len(lista) if isinstance(lista, list) else -1

    c, r, _ = llamar("DELETE", f"/contacts/{contacto(A, b)['id']}", cookie=A)
    y = contacto(B, a)
    ver("VC-DES-01", "Ana elimina a Beto de su libreta", "204 y Beto ve a Ana como esperando confirmación",
        f"{c} {y and y['estado']}", c == 204 and bool(y) and y["estado"] == "invited")
    c, r, _ = llamar("POST", f"/conversations/direct/{ida}", cookie=B)
    c2, r2, _ = llamar("POST", f"/conversations/direct/{idb}", cookie=A)
    ver("VC-DES-02", "Cada uno intenta abrir el chat con el otro", "403 en los dos sentidos", f"{c} {err(r)} / {c2} {err(r2)}",
        c == 403 and c2 == 403)
    c, r, _ = llamar("POST", "/tasks", {"titulo": "Después", "assignee_user_id": ida}, cookie=B)
    ver("VC-DES-03", "Beto le delega una tarea a Ana", '403 "Solo puedes delegar tareas con tus contactos"', f"{c} {err(r)}",
        c == 403 and "delegar tareas" in err(r))
    c, r, _ = llamar("POST", f"/conversations/{E['conv']}/messages", {"texto": "Sigo acá"}, cookie=B)
    ver("VC-DES-04", "Beto escribe en el chat que ya tenía con Ana", "rechazo: el README dice que deja de haber chat en los dos sentidos",
        f"{c} {err(r)}", c in (403, 404))
    antes = mensajes()
    c, r, _ = llamar("POST", f"/tasks/{t1.get('id')}/remind", cookie=A)
    ver("VC-DES-12", "Ana recuerda una tarea delegada a Beto después de eliminarlo", "403 y ningún mensaje nuevo en el chat",
        f"{c} {err(r)} mensajes nuevos={mensajes() - antes}", c == 403 and mensajes() == antes)
    c, r, _ = llamar("PATCH", f"/tasks/{t2.get('id')}/status", {"estado": "done"}, cookie=B)
    ver("VC-DES-13", "Beto termina una tarea que Ana le delegó, después de que Ana lo eliminó", "200 y ningún mensaje nuevo en el chat",
        f"{c} {r.get('estado') or err(r)} mensajes nuevos={mensajes() - antes}", c == 200 and mensajes() == antes)
    c, lista, _ = llamar("GET", "/conversations", cookie=A)
    ver("VC-DES-05", "Ana lista sus conversaciones", "sin esperado: ¿sigue viendo el chat con Beto?",
        f"{c} directos={sum(1 for x in lista if x.get('tipo') == 'direct')}", None)
    c, r, _ = llamar("POST", f"/groups/{E['grupo']['id']}/members", {"userIds": [idb]}, cookie=A)
    c2, miembros, _ = llamar("GET", f"/groups/{E['grupo']['id']}/members", cookie=B)
    ver("VC-DES-06", "Beto consulta el grupo que compartía con Ana", "sin esperado: el README dice que deja de haber grupos",
        f"{c2} miembros={len(miembros) if isinstance(miembros, list) else err(miembros)}", None)
    c, r, _ = llamar("POST", "/groups", {"nombre": f"Nuevo {CORRIDA}", "memberIds": [idb]}, cookie=A)
    ver("VC-DES-07", "Ana crea otro grupo con Beto", "201 con un solo miembro", f"{c} miembros={r.get('miembros')}",
        c == 201 and r.get("miembros") == 1)
    c, r, _ = llamar("POST", "/contacts/import", {"contacts": [{"nombre": "Ana", "email": a}]}, cookie=B)
    _, pedidos, _ = llamar("GET", "/contacts/requests", cookie=A)
    ver("VC-DES-08", "Beto vuelve a agregar a Ana", "Ana recibe una solicitud nueva (README)", f"{c} {r} solicitudes={len(pedidos)}",
        c == 200 and len(pedidos) == 1)
    c, r, _ = llamar("POST", "/contacts/import", {"contacts": [{"nombre": "Beto", "email": b}]}, cookie=A)
    _, pedidos, _ = llamar("GET", "/contacts/requests", cookie=B)
    ver("VC-DES-09", "Ana vuelve a agregar a Beto", "200 y los dos quedan vinculados o Beto recibe una solicitud",
        f"{c} {r} solicitudes={len(pedidos)}", c == 200 and (r.get("vinculados") == 1 or len(pedidos) == 1))
    if pedidos:
        llamar("POST", f"/contacts/requests/{pedidos[0]['id']}/accept", cookie=B)
    x, y = contacto(A, b), contacto(B, a)
    ver("VC-DES-10", "Estado final de los dos contactos", "vinculados", f"{x and x['estado']} / {y and y['estado']}",
        bool(x and y) and x["estado"] == y["estado"] == "linked")
    c, r, _ = llamar("POST", f"/conversations/{E['conv']}/messages", {"texto": "De vuelta"}, cookie=B)
    ver("VC-DES-11", "Beto escribe en el chat después de volver a vincularse", "201", f"{c} {err(r)}", c == 201)
    antes = mensajes()
    c, r, _ = llamar("POST", f"/tasks/{t1.get('id')}/remind", cookie=A)
    ver("VC-DES-14", "Ana recuerda la tarea después de volver a vincularse", "200 y un mensaje nuevo en el chat",
        f"{c} {err(r)} mensajes nuevos={mensajes() - antes}", c == 200 and mensajes() == antes + 1)
    c, r, _ = llamar("PATCH", f"/tasks/{t1.get('id')}/status", {"estado": "done"}, cookie=B)
    ver("VC-DES-15", "Beto termina la tarea después de volver a vincularse", "200 y un mensaje nuevo en el chat",
        f"{c} {r.get('estado') or err(r)} mensajes nuevos={mensajes() - antes}", c == 200 and mensajes() == antes + 2)


def recuperacion():
    a, r_ = correo("ana"), correo("respaldo")
    A, C = E["ck_ana"], E["ck_caro"]
    c, r, _ = llamar("POST", "/me/recovery-email", {"email": a}, cookie=A)
    ver("VC-REC-01", "Ana pone su correo principal como correo de recuperación", "400", f"{c} {err(r)}", c == 400)
    c, r, _ = llamar("POST", "/me/recovery-email", {"email": a}, cookie=C)
    tok = token_del_registro(a, "verify_recovery")
    ver("VC-REC-02", "Caro pide como correo de recuperación el correo de Ana", "200 y no se envía ningún link",
        f"{c} {r} link={'sí' if tok else 'no'}", c == 200 and not tok)
    c, r, _ = llamar("POST", "/me/recovery-email", {"email": r_}, cookie=A)
    tok = token_del_registro(r_, "verify_recovery")
    c2, r2, _ = llamar("POST", "/me/recovery-email/verify", {"token": tok}, cookie=C)
    ver("VC-REC-03", "Caro canjea el link de confirmación de Ana", "400", f"{c2} {err(r2)}", c2 == 400)
    c2, r2, _ = llamar("POST", "/me/recovery-email/verify", {"token": tok}, cookie=A)
    ver("VC-REC-04", "Ana confirma su correo de recuperación", "200 con el correo guardado", f"{c2} {r2.get('recovery_email')}",
        c2 == 200 and r2.get("recovery_email") == r_)
    perfil, _ = ingresar(r_)
    ver("VC-REC-05", "Ingresar con el correo de recuperación", "entra a la cuenta de Ana", perfil.get("email"),
        perfil.get("id") == E["ana"]["id"])
    time.sleep(0.5)
    with open(REGISTRO, encoding="utf-8", errors="replace") as f:
        aviso = any(f"Email para {a}" in l and "recuperaci" in l for l in f)
    ver("VC-REC-06", "Aviso al correo principal por el ingreso con el de recuperación", "se envía", "sí" if aviso else "no", aviso)


def tareas_y_voz():
    A, B = E["ck_ana"], E["ck_beto"]
    g = E["grupo"]["id"]
    c, t, _ = llamar("POST", "/tasks", {"titulo": f"Grupal {CORRIDA}", "assignee_group_id": g, "due_date": "2026-12-31"}, cookie=A)
    ver("VC-TAR-01", "Ana delega una tarea al grupo", "201", f"{c} {err(t)}", c == 201)
    c, r, _ = llamar("POST", f"/tasks/{t.get('id')}/take", cookie=E["ck_caro"])
    ver("VC-TAR-02", "Caro, que no es del grupo, toma la tarea", "404", f"{c} {err(r)}", c == 404)
    c, r, _ = llamar("POST", f"/tasks/{t.get('id')}/take", cookie=B)
    c2, r2, _ = llamar("POST", f"/tasks/{t.get('id')}/take", cookie=A)
    ver("VC-TAR-03", "Beto toma la tarea y después Ana", "200 y 409", f"{c} / {c2} {err(r2)}", c == 200 and c2 == 409)
    c, r, _ = llamar("PATCH", f"/tasks/{t.get('id')}/status", {"estado": "done"}, cookie=A)
    c2, r2, _ = llamar("PATCH", f"/tasks/{t.get('id')}/status", {"estado": "done"}, cookie=B)
    ver("VC-TAR-04", "Ana y después Beto marcan la tarea como hecha", "404 para Ana y 200 para Beto", f"{c} / {c2} {r2.get('estado')}",
        c == 404 and c2 == 200 and r2.get("estado") == "done")
    c, t2, _ = llamar("POST", "/tasks", {"titulo": "   ", "assignee_group_id": g}, cookie=A)
    ver("VC-TAR-05", "Delegar una tarea con el título en blanco", "400", f"{c} {err(t2)}", c == 400)
    c, t3, _ = llamar("POST", "/tasks", {"titulo": f"Recordar {CORRIDA}", "assignee_group_id": g}, cookie=A)
    c1, _, _ = llamar("POST", f"/tasks/{t3.get('id')}/remind", cookie=A)
    c2, r2, _ = llamar("POST", f"/tasks/{t3.get('id')}/remind", cookie=A)
    ver("VC-TAR-06", "Enviar dos recordatorios seguidos", "200 y 429", f"{c1} / {c2} {err(r2)}", c1 == 200 and c2 == 429)
    c, r, _ = llamar("POST", f"/conversations/{E['grupo']['conversation_id']}/messages", {"texto": "x" * 4001}, cookie=A)
    ver("VC-TAR-07", "Enviar un mensaje de 4001 letras", "400", f"{c} {err(r)}", c == 400)
    _, canales, _ = llamar("GET", f"/groups/{g}/voice", cookie=A)
    c, r, _ = llamar("POST", f"/voice/{canales[0]['id']}/join", cookie=E["ck_caro"])
    c2, r2, _ = llamar("POST", f"/voice/{canales[0]['id']}/join", cookie=B)
    _, grupos, _ = llamar("GET", "/groups", cookie=A)
    en_voz = next((x.get("en_voz") for x in grupos if x["id"] == g), None)
    ver("VC-VOZ-01", "Caro y Beto entran al canal de voz del grupo", "404 para Caro, 200 para Beto y el grupo informa uno en voz",
        f"{c} / {c2} en_voz={en_voz}", c == 404 and c2 == 200 and en_voz == 1)
    c, r, _ = llamar("DELETE", f"/groups/{g}", cookie=B)
    ver("VC-GRU-01", "Beto, que no administra, elimina el grupo", "403", f"{c} {err(r)}", c == 403)
    c, r, _ = llamar("GET", "/conversations/no-es-un-id/messages", cookie=A)
    ver("VC-GRU-02", "Pedir una conversación con un identificador mal formado", "400", f"{c} {err(r)}", c == 400)


def entre_sitios():
    perfil, _ = ingresar(correo("sitio"))
    c, r, _ = llamar("POST", "/auth/magic/request", {"email": correo("sitio")})
    c, r, h = llamar("POST", "/auth/magic/verify", {"token": token_del_registro(correo("sitio"), "login_token")})
    ck, crudo = cookie_de(h)
    ver("VC-SIT-01", "Ingresar con CROSS_SITE_COOKIE=true", "cookie con SameSite=None, Secure y HttpOnly",
        re.sub(r"=[^;]+", "=[valor]", crudo, 1), all(x in crudo for x in ("SameSite=None", "Secure", "HttpOnly")))
    c, r, _ = llamar("PATCH", "/me", {"nombre": "Otro"}, cookie=ck, cabeceras={"Origin": "https://otro-sitio.invalid"})
    ver("VC-SIT-02", "Cambiar el perfil con la sesión desde otro origen", "403", f"{c} {err(r)}", c == 403)
    c, r, _ = llamar("POST", "/auth/logout-all", cookie=ck, cabeceras={"Origin": "https://otro-sitio.invalid"})
    c2, _, _ = llamar("GET", "/me", cookie=ck)
    ver("VC-SIT-03", "Cerrar todas las sesiones desde otro origen", "403 y la sesión sigue activa", f"{c} / {c2}", c == 403 and c2 == 200)
    c, r, h = llamar("POST", "/auth/logout", cookie=ck)
    crudo = h.get("Set-Cookie") or ""
    ver("VC-SIT-04", "Cerrar la sesión", "la cookie se borra con los mismos atributos (SameSite=None; Secure)",
        re.sub(r"=[^;]*", "=[valor]", crudo, 1), "SameSite=None" in crudo and "Secure" in crudo)


def produccion():
    conocido = sys.argv[4] if len(sys.argv) > 4 else str(uuid.uuid4())
    c, r, _ = llamar("GET", "/auth/config")
    ver("VC-PRO-01", "Consultar los métodos de ingreso", "200 con dev en falso", f"{c} {r}", c == 200 and r.get("dev") is False)
    c, r, _ = llamar("GET", "/me", cabeceras={"x-user-id": conocido})
    ver("VC-PRO-02", "Consultar el perfil solo con x-user-id de una cuenta real", "401", f"{c} {err(r)}", c == 401)
    c, r, _ = llamar("POST", "/profiles", {"nombre": "Sin ingreso"})
    c2, r2, _ = llamar("GET", "/profiles/demo")
    ver("VC-PRO-03", "Crear un perfil sin ingreso y listar los perfiles de ejemplo", "404 en los dos", f"{c} / {c2}", c == 404 and c2 == 404)
    c, r, _ = llamar("POST", "/auth/magic/request", {"email": correo("prod")})
    ver("VC-PRO-04", "Pedir el link sin proveedor de correo configurado", "503 y el link no se escribe en el registro",
        f"{c} {err(r)} link={'sí' if token_del_registro(correo('prod'), 'login_token') else 'no'}",
        c == 503 and not token_del_registro(correo("prod"), "login_token"))


if MODO == "entre-sitios":
    bloque("VC-SIT", entre_sitios)
elif MODO == "produccion":
    bloque("VC-PRO", produccion)
else:
    for nombre, f in (("VC-AUT", ingreso), ("VC-AUT", sesiones), ("VC-CON", contactos), ("VC-DES", desvincular),
                      ("VC-REC", recuperacion), ("VC-TAR", tareas_y_voz)):
        bloque(nombre, f)
    print(f"USUARIO | {E.get('ana', {}).get('id', '')}")
print(f"TOTAL | PASA {cuenta['PASA']} | FALLA {cuenta['FALLA']} | DATO {cuenta['DATO']}")
