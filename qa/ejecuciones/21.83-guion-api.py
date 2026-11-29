#!/usr/bin/env python3
"""Casos de API de Casita (21.83-plan-de-pruebas.md, sección 7).

Se ejecuta dentro de la PC de prueba, con Casita levantada:  python3 -I 21.83-guion-api.py
Crea sus propios perfiles de prueba, con teléfonos inventados al azar; no usa datos reales.
Cada línea: ID | paso | esperado | obtenido | PASA, FALLA o DATO (sin esperado definido).
"""
import datetime, json, random, sys, urllib.error, urllib.request, uuid

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000") + "/api"
CORRIDA = random.randint(1000, 9999)


def llamar(metodo, ruta, cuerpo=None, usuario=None, crudo=None, base=BASE):
    datos = crudo if crudo is not None else (json.dumps(cuerpo).encode() if cuerpo is not None else None)
    req = urllib.request.Request(base + ruta, method=metodo, data=datos)
    if datos is not None:
        req.add_header("Content-Type", "application/json")
    if usuario:
        req.add_header("x-user-id", usuario)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            c, b = r.status, r.read()
    except urllib.error.HTTPError as e:
        c, b = e.code, e.read()
    except (urllib.error.URLError, OSError) as e:
        return 0, {"error": str(getattr(e, "reason", e))}
    try:
        return c, json.loads(b) if b else {}
    except ValueError:
        return c, {"error": b[:160].decode(errors="replace")}


def err(r):
    return (r.get("error") or r.get("message") or "") if isinstance(r, dict) else ""


def ver(caso, paso, esperado, obtenido, ok):
    estado = "DATO" if ok is None else ("PASA" if ok else "FALLA")
    print(f"{caso} | {paso} | esperado: {esperado} | obtenido: {str(obtenido)[:330]} | {estado}", flush=True)


def telefono():
    return f"+54 9 11 4{CORRIDA}-{random.randint(1000, 9999)}"


def perfil(nombre, tel=None):
    c, r = llamar("POST", "/profiles", {"nombre": f"QA {nombre} {CORRIDA}", "telefono": tel or telefono()})
    if c != 201:
        raise RuntimeError(f"no se pudo crear el perfil {nombre}: {c} {err(r)}")
    return r


def bloque(nombre, f):
    try:
        f()
    except Exception as x:  # un bloque que falla no corta la corrida
        print(f"{nombre} | ERROR DEL GUION: {type(x).__name__}: {str(x)[:300]}", flush=True)


def es_4xx(c):
    return 400 <= c < 500


A = B = C = D = None
GRUPO = CONV_GRUPO = None


def conv_de_grupo(usuario, grupo_id):
    c, r = llamar("GET", "/conversations", usuario=usuario)
    return next((x["id"] for x in r if x.get("group_id") == grupo_id), None) if isinstance(r, list) else None


# ------------------------------------------------------------------ perfiles
def perfiles():
    global A, B, C, D
    c, r = llamar("GET", "/health", base=BASE[:-4])
    ver("CAS-ARR-03", "GET /health", "200 con status ok y database ok", f"{c} {r}", c == 200 and r.get("status") == "ok" and r.get("database") == "ok")
    c, r = llamar("GET", "/profiles/demo")
    nombres = sorted(x.get("nombre", "") for x in r) if isinstance(r, list) else r
    ver("CAS-PER-01", "GET /profiles/demo", "los 4 usuarios de prueba del README", f"{c} {nombres}",
        c == 200 and nombres == ["Diego Fernandez", "Lucia Gomez", "Martin Ruiz", "Sofia Martinez"])
    A, B, C, D = perfil("Ana"), perfil("Beto"), perfil("Caro"), perfil("Dani")
    ver("CAS-PER-02", "POST /profiles con nombre y teléfono", "201 con id, nombre y teléfono", f"201; campos: {sorted(A.keys())}", bool(A.get("id")) and A.get("telefono"))
    c, r = llamar("POST", "/profiles", {"telefono": telefono()})
    ver("CAS-PER-03", "crear perfil sin nombre", "400", f"{c} {err(r)}", c == 400)
    c, r = llamar("POST", "/profiles", {"nombre": "   ", "telefono": telefono()})
    ver("CAS-PER-04", "crear perfil con el nombre en blanco (tres espacios)", "400", f"{c} {err(r)}", c == 400)
    c, r = llamar("POST", "/profiles", {"nombre": f"QA Duplicado {CORRIDA}", "telefono": A["telefono"]})
    ver("CAS-PER-05", "crear perfil con un teléfono que ya tiene cuenta", "4xx con un mensaje que explique que el teléfono ya está en uso", f"{c} {err(r)}", es_4xx(c))
    c, r = llamar("POST", "/profiles", {"nombre": f"QA Formato {CORRIDA}", "telefono": A["telefono"].replace(" ", "").replace("-", "")})
    ver("CAS-PER-05", "mismo teléfono escrito sin espacios ni guion", "4xx: es el mismo número", f"{c} {err(r)}", es_4xx(c))
    c, r = llamar("GET", "/me")
    ver("CAS-PER-06", "GET /me sin encabezado x-user-id", "401", f"{c} {err(r)}", c == 401)
    c, r = llamar("GET", "/me", usuario=str(uuid.uuid4()))
    ver("CAS-PER-06", "GET /me con un id que no existe", "404 o 401", f"{c} {err(r)}", c in (401, 404))
    c, r = llamar("GET", "/me", usuario="no-es-un-uuid")
    ver("CAS-PER-06", "GET /me con un id que no es UUID", "4xx", f"{c} {err(r)}", es_4xx(c))
    c, r = llamar("GET", "/me", usuario=A["id"])
    ver("CAS-PER-07", "GET /me del perfil creado", "200 con el mismo nombre y teléfono", f"{c} {r.get('nombre')}", c == 200 and r.get("id") == A["id"] and r.get("telefono") == A["telefono"])
    c, r = llamar("PATCH", "/me", {"nombre": f"QA Ana editada {CORRIDA}", "color": "#3366ff"}, A["id"])
    ver("CAS-PER-08", "PATCH /me cambia nombre y color", "200; el teléfono se conserva", f"{c} nombre {r.get('nombre')}; color {r.get('color')}; teléfono conservado: {r.get('telefono') == A['telefono']}",
        c == 200 and r.get("color") == "#3366ff" and r.get("telefono") == A["telefono"])
    c, r = llamar("PATCH", "/me", {"nombre": "QA Ana", "telefono": B["telefono"]}, A["id"])
    ver("CAS-PER-09", "PATCH /me con el teléfono de otro perfil", "4xx con mensaje claro", f"{c} {err(r)}", es_4xx(c))
    c, r = llamar("GET", f"/profiles/{B['id']}")
    ver("CAS-PER-10", "GET /profiles/:id de otro usuario, sin identificarse", "401: el teléfono de un perfil no se entrega a quien no se identifica", f"{c}; devuelve teléfono: {'sí' if isinstance(r, dict) and r.get('telefono') else 'no'}", c == 401)
    c, r = llamar("GET", "/profiles/no-es-un-uuid")
    ver("CAS-ERR-01", "GET /profiles/ con un id que no es UUID", "4xx", f"{c} {err(r)}", es_4xx(c))


# ------------------------------------------------------------------ contactos
def contactos():
    c, r = llamar("POST", "/contacts/import", {"contacts": [{"nombre": "Beto", "telefono": B["telefono"]}]}, A["id"])
    fila = (r.get("contacts") or [{}])[0] if isinstance(r, dict) else {}
    ver("CAS-CON-01", "importar un número que ya tiene cuenta", "201; el contacto queda vinculado (linked_user_id = perfil de Beto, estado linked)", f"{c} importados {r.get('imported')}; estado {fila.get('estado')}; vinculado a Beto: {fila.get('linked_user_id') == B['id']}",
        c == 201 and fila.get("linked_user_id") == B["id"] and fila.get("estado") == "linked")
    sin_cuenta = telefono()
    c, r = llamar("POST", "/contacts/import", {"contacts": [{"nombre": "Sin cuenta", "telefono": sin_cuenta}]}, A["id"])
    fila = (r.get("contacts") or [{}])[0] if isinstance(r, dict) else {}
    ver("CAS-CON-02", "importar un número sin cuenta", "201; estado pending y sin vínculo", f"{c} estado {fila.get('estado')}; vínculo {fila.get('linked_user_id')}", c == 201 and fila.get("estado") == "pending" and not fila.get("linked_user_id"))
    ver("CAS-CON-03", "link de invitación para el número sin cuenta", "la respuesta trae un link de invitación, o existe una ruta para pedirlo", f"campos del contacto: {sorted(fila.keys())}",
        any("invit" in k or "link" in k for k in fila if k != "linked_user_id"))
    c, r = llamar("POST", "/contacts/import", {"contacts": [{"nombre": "Beto otra vez", "telefono": B["telefono"].replace(" ", "").replace("-", "").replace("+", "")}]}, A["id"])
    c2, lista = llamar("GET", "/contacts", usuario=A["id"])
    de_beto = [x for x in lista if x.get("linked_user_id") == B["id"]] if isinstance(lista, list) else []
    ver("CAS-CON-04", "volver a importar el mismo número con otro formato", "un solo contacto para ese número, con el nombre nuevo", f"{c}; contactos de ese número: {len(de_beto)}; nombre: {de_beto[0].get('nombre') if de_beto else None}",
        c == 201 and len(de_beto) == 1 and de_beto[0].get("nombre") == "Beto otra vez")
    varios = [{"nombre": "Caro", "telefono": C["telefono"]}, {"telefono": telefono()}, {"nombre": "Sin número", "telefono": "abc"}]
    c, r = llamar("POST", "/contacts/import", {"contacts": varios}, A["id"])
    ver("CAS-CON-05", "importar tres líneas: una con cuenta, una sin nombre y una con el teléfono 'abc'", "201 con 2 importados y un aviso de la línea rechazada", f"{c} importados {r.get('imported')}; campos de la respuesta: {sorted(r.keys()) if isinstance(r, dict) else r}",
        c == 201 and r.get("imported") == 2 and len(r.keys()) > 2)
    c, r = llamar("POST", "/contacts/import", {"contacts": [{"nombre": "Yo", "telefono": A["telefono"]}]}, A["id"])
    ver("CAS-CON-06", "importar el propio número", "4xx o se omite: uno no es contacto de sí mismo", f"{c} importados {r.get('imported') if isinstance(r, dict) else r}", es_4xx(c) or (isinstance(r, dict) and r.get("imported") == 0))
    c, lista_b = llamar("GET", "/contacts", usuario=B["id"])
    ver("CAS-CON-07", "Beto consulta sus contactos", "lista vacía: los contactos de Ana no se ven", f"{c} {len(lista_b) if isinstance(lista_b, list) else lista_b} contactos", c == 200 and lista_b == [])
    ajeno = de_beto[0]["id"] if de_beto else str(uuid.uuid4())
    c, r = llamar("DELETE", f"/contacts/{ajeno}", usuario=B["id"])
    ver("CAS-CON-07", "Beto borra un contacto de Ana", "404", f"{c} {err(r)}", c == 404)
    # El número se importa primero y la cuenta se crea después: el brief pide que quede vinculado.
    futuro = telefono()
    llamar("POST", "/contacts/import", {"contacts": [{"nombre": "Futuro", "telefono": futuro}]}, A["id"])
    nuevo = perfil("Futuro", futuro)
    c, lista = llamar("GET", "/contacts", usuario=A["id"])
    fila = next((x for x in lista if x.get("nombre") == "Futuro"), {}) if isinstance(lista, list) else {}
    ver("CAS-CON-08", "el contacto importado crea su cuenta después", "el contacto pasa a vinculado con la cuenta nueva", f"estado {fila.get('estado')}; vinculado: {fila.get('linked_user_id') == nuevo['id']}", fila.get("linked_user_id") == nuevo["id"])
    c, r = llamar("DELETE", f"/contacts/{fila.get('id')}", usuario=A["id"])
    c2, lista = llamar("GET", "/contacts", usuario=A["id"])
    ver("CAS-CON-09", "Ana borra un contacto propio", "204 y ya no aparece en la lista", f"{c}; sigue en la lista: {'sí' if any(x.get('id') == fila.get('id') for x in lista) else 'no'}", c == 204 and not any(x.get("id") == fila.get("id") for x in lista))
    c, r = llamar("POST", "/contacts/import", {"contacts": []}, A["id"])
    ver("CAS-CON-10", "importar una lista vacía", "4xx o 201 con 0 importados", f"{c} {r}", es_4xx(c) or r.get("imported") == 0)
    c, r = llamar("POST", "/contacts/import", {"contacts": [{"nombre": "x"}]}, A["id"])
    ver("CAS-CON-10", "importar una línea sin teléfono", "400", f"{c} {err(r)}", c == 400)


# ------------------------------------------------------------------ grupos
def grupos():
    global GRUPO, CONV_GRUPO
    c, g = llamar("POST", "/groups", {"nombre": f"QA Grupo {CORRIDA}", "emoji": "🏠"}, A["id"])
    GRUPO = g.get("id")
    c2, lista = llamar("GET", "/groups", usuario=A["id"])
    c3, det = llamar("GET", f"/groups/{GRUPO}", usuario=A["id"])
    CONV_GRUPO = conv_de_grupo(A["id"], GRUPO)
    miembros = det.get("members", []) if isinstance(det, dict) else []
    ver("CAS-GRU-01", "Ana crea un grupo", "201; aparece en su lista; Ana es admin; el grupo tiene su conversación", f"{c}; en la lista: {any(x.get('id') == GRUPO for x in lista)}; rol de Ana: {det.get('rol')}; miembros: {len(miembros)}; conversación: {'sí' if CONV_GRUPO else 'no'}",
        c == 201 and any(x.get("id") == GRUPO for x in lista) and det.get("rol") == "admin" and len(miembros) == 1 and bool(CONV_GRUPO))
    c, r = llamar("POST", "/groups", {"emoji": "x"}, A["id"])
    ver("CAS-GRU-02", "crear grupo sin nombre", "400", f"{c} {err(r)}", c == 400)
    c, r = llamar("POST", "/groups", {"nombre": "   "}, A["id"])
    ver("CAS-GRU-02", "crear grupo con el nombre en blanco (tres espacios)", "400", f"{c} {err(r)}", c == 400)
    c, r = llamar("POST", f"/groups/{GRUPO}/members", {"user_id": B["id"]}, A["id"])
    c2, lista_b = llamar("GET", "/groups", usuario=B["id"])
    ver("CAS-GRU-03", "Ana (admin) agrega a Beto", "201 con rol member; Beto ve el grupo", f"{c} rol {r.get('rol')}; Beto ve el grupo: {any(x.get('id') == GRUPO for x in lista_b)}",
        c == 201 and r.get("rol") == "member" and any(x.get("id") == GRUPO for x in lista_b))
    llamar("POST", f"/groups/{GRUPO}/members", {"user_id": C["id"]}, A["id"])
    c, r = llamar("POST", f"/groups/{GRUPO}/members", {"user_id": D["id"]}, B["id"])
    ver("CAS-GRU-04", "Beto (miembro, no admin) agrega a Dani", "403", f"{c} {err(r)}", c == 403)
    c, r = llamar("POST", f"/groups/{GRUPO}/members", {"user_id": D["id"]}, D["id"])
    ver("CAS-GRU-04", "Dani (no es miembro) se agrega a sí mismo", "403", f"{c} {err(r)}", c == 403)
    c, r = llamar("GET", f"/groups/{GRUPO}", usuario=D["id"])
    ver("CAS-GRU-05", "Dani (no es miembro) consulta el grupo", "404 o 403", f"{c} {err(r)}", c in (403, 404))
    c, r = llamar("POST", f"/groups/{GRUPO}/members", {"user_id": str(uuid.uuid4())}, A["id"])
    ver("CAS-GRU-06", "agregar a un usuario que no existe", "4xx con mensaje claro", f"{c} {err(r)}", es_4xx(c))
    c, r = llamar("DELETE", f"/groups/{GRUPO}/members/{C['id']}", usuario=B["id"])
    ver("CAS-GRU-07", "Beto (no admin) saca a Caro", "403", f"{c} {err(r)}", c == 403)
    c, r = llamar("DELETE", f"/groups/{GRUPO}/members/{B['id']}", usuario=B["id"])
    ver("CAS-GRU-08", "Beto sale del grupo por su cuenta", "204: un miembro puede salir de un grupo", f"{c} {err(r)}", c == 204)
    llamar("POST", f"/groups/{GRUPO}/members", {"user_id": B["id"]}, A["id"])
    # Grupo aparte para no dejar sin admin el grupo de los demás casos.
    c, g2 = llamar("POST", "/groups", {"nombre": f"QA Sin admin {CORRIDA}"}, A["id"])
    llamar("POST", f"/groups/{g2.get('id')}/members", {"user_id": B["id"]}, A["id"])
    c, r = llamar("DELETE", f"/groups/{g2.get('id')}/members/{A['id']}", usuario=A["id"])
    c2, det = llamar("GET", f"/groups/{g2.get('id')}", usuario=B["id"])
    admins = [m for m in det.get("members", []) if m.get("rol") == "admin"] if isinstance(det, dict) else []
    ver("CAS-GRU-09", "la única admin se saca a sí misma de un grupo con otro miembro", "4xx, o el grupo queda con otro admin", f"{c}; admins que quedan: {len(admins)}; miembros: {len(det.get('members', [])) if isinstance(det, dict) else det}", es_4xx(c) or len(admins) >= 1)
    c, r = llamar("POST", f"/groups/{GRUPO}/members", {"user_id": B["id"], "rol": "jefe"}, A["id"])
    ver("CAS-GRU-10", "agregar con un rol que no existe", "400", f"{c} {err(r)}", c == 400)


# ------------------------------------------------------------------ chat
def chat():
    c, m = llamar("POST", f"/conversations/{CONV_GRUPO}/messages", {"texto": "Hola grupo"}, A["id"])
    c2, ms = llamar("GET", f"/conversations/{CONV_GRUPO}/messages", usuario=B["id"])
    ultimo = ms[-1] if isinstance(ms, list) and ms else {}
    ver("CAS-CHA-01", "Ana escribe en el grupo y Beto lee", "201; Beto ve el texto con el nombre de quien lo envió", f"{c}; Beto ve: '{ultimo.get('texto')}' de '{ultimo.get('sender_nombre')}'", c == 201 and ultimo.get("texto") == "Hola grupo" and "Ana" in str(ultimo.get("sender_nombre")))
    c, r = llamar("GET", f"/conversations/{CONV_GRUPO}/messages", usuario=D["id"])
    c2, r2 = llamar("POST", f"/conversations/{CONV_GRUPO}/messages", {"texto": "intruso"}, D["id"])
    ver("CAS-CHA-02", "Dani (no es miembro) lee y escribe en el chat del grupo", "404 o 403 en los dos", f"leer {c}; escribir {c2}", c in (403, 404) and c2 in (403, 404))
    c, r = llamar("POST", f"/conversations/{CONV_GRUPO}/messages", {"texto": ""}, A["id"])
    ver("CAS-CHA-03", "mensaje vacío", "400", f"{c} {err(r)}", c == 400)
    c, r = llamar("POST", f"/conversations/{CONV_GRUPO}/messages", {"texto": "   "}, A["id"])
    ver("CAS-CHA-03", "mensaje con solo espacios", "400", f"{c} {err(r)}", c == 400)
    # No leídos: Caro todavía no abrió el chat.
    c, convs = llamar("GET", "/conversations", usuario=C["id"])
    c2, grupos_c = llamar("GET", "/groups", usuario=C["id"])
    campos = sorted(set(k for x in (convs if isinstance(convs, list) else []) + (grupos_c if isinstance(grupos_c, list) else []) for k in x))
    ver("CAS-CHA-04", "contador de no leídos de Caro después del mensaje de Ana", "la conversación o el grupo traen la cantidad de mensajes sin leer", f"campos de /conversations y /groups: {campos}", any("unread" in k or "leid" in k or "read" in k for k in campos))
    c, r = llamar("POST", f"/conversations/{CONV_GRUPO}/read", usuario=C["id"])
    ver("CAS-CHA-05", "Caro marca el chat como leído", "200", f"{c} {r}", c == 200)
    c, r = llamar("POST", f"/conversations/{CONV_GRUPO}/read", usuario=D["id"])
    ver("CAS-CHA-05", "Dani (no es miembro) marca como leído el chat del grupo", "404 o 403", f"{c} {r}", c in (403, 404))
    c, d1 = llamar("POST", f"/conversations/direct/{B['id']}", usuario=A["id"])
    c2, d2 = llamar("POST", f"/conversations/direct/{B['id']}", usuario=A["id"])
    c3, d3 = llamar("POST", f"/conversations/direct/{A['id']}", usuario=B["id"])
    ver("CAS-CHA-06", "Ana abre un chat directo con Beto; lo repite; Beto lo abre con Ana", "siempre la misma conversación", f"{c} {c2} {c3}; misma conversación: {d1.get('id') == d2.get('id') == d3.get('id')}", c in (200, 201) and d1.get("id") and d1.get("id") == d2.get("id") == d3.get("id"))
    directo = d1.get("id")
    llamar("POST", f"/conversations/{directo}/messages", {"texto": "Hola Beto"}, A["id"])
    c, ms = llamar("GET", f"/conversations/{directo}/messages", usuario=B["id"])
    c2, r2 = llamar("GET", f"/conversations/{directo}/messages", usuario=C["id"])
    ver("CAS-CHA-07", "mensaje directo: lo lee Beto; Caro intenta leerlo", "Beto 200 con el texto; Caro 404 o 403", f"Beto {c} '{ms[-1].get('texto') if isinstance(ms, list) and ms else ms}'; Caro {c2}", c == 200 and ms[-1].get("texto") == "Hola Beto" and c2 in (403, 404))
    c, convs = llamar("GET", "/conversations", usuario=B["id"])
    fila = next((x for x in convs if x.get("id") == directo), {}) if isinstance(convs, list) else {}
    ver("CAS-CHA-08", "Beto lista sus conversaciones", "el chat directo dice con quién es (nombre o id de la otra persona)", f"campos del chat directo: {sorted(fila.keys())}", any(k not in ("id", "tipo", "group_id", "created_at", "group_nombre") for k in fila))
    c, r = llamar("POST", f"/conversations/direct/{A['id']}", usuario=A["id"])
    ver("CAS-CHA-09", "chat directo con uno mismo", "4xx", f"{c} {err(r)}", es_4xx(c))
    c, r = llamar("POST", f"/conversations/direct/{uuid.uuid4()}", usuario=A["id"])
    ver("CAS-CHA-09", "chat directo con un usuario que no existe", "4xx", f"{c} {err(r)}", es_4xx(c))
    c, r = llamar("POST", f"/conversations/direct/{D['id']}", usuario=A["id"])
    ver("CAS-CHA-10", "chat directo con alguien que no es contacto (Dani)", "se registra el resultado: el brief no define si hace falta ser contacto", f"{c} {err(r)}", None)
    llamar("DELETE", f"/groups/{GRUPO}/members/{C['id']}", usuario=A["id"])
    c, r = llamar("GET", f"/conversations/{CONV_GRUPO}/messages", usuario=C["id"])
    ver("CAS-CHA-11", "Caro, sacada del grupo, lee el chat", "404 o 403", f"{c} {err(r)}", c in (403, 404))
    llamar("POST", f"/groups/{GRUPO}/members", {"user_id": C["id"]}, A["id"])
    c, r = llamar("POST", f"/conversations/{CONV_GRUPO}/messages", {"texto": "x" * 20000}, A["id"])
    ver("CAS-CHA-12", "mensaje de 20.000 letras", "se registra el resultado: no hay límite definido", f"{c} {err(r)}", None)
    c, r = llamar("GET", "/conversations/no-es-un-uuid/messages", usuario=A["id"])
    ver("CAS-ERR-01", "leer mensajes con un id que no es UUID", "4xx", f"{c} {err(r)}", es_4xx(c))


# ------------------------------------------------------------------ tareas
def tareas():
    hoy = datetime.date.today()
    ayer, manana = (hoy - datetime.timedelta(days=1)).isoformat(), (hoy + datetime.timedelta(days=1)).isoformat()
    c, d = llamar("POST", f"/conversations/direct/{B['id']}", usuario=A["id"])
    directo = d.get("id")

    def mis(usuario):
        c, r = llamar("GET", "/tasks", usuario=usuario)
        return r if isinstance(r, list) else []

    def ultimo(conv, usuario):
        c, r = llamar("GET", f"/conversations/{conv}/messages", usuario=usuario)
        return r[-1] if isinstance(r, list) and r else {}

    c, t = llamar("POST", "/tasks", {"titulo": "Comprar pan", "detalle": "integral", "due_date": manana, "assignee_user_id": B["id"], "conversation_id": directo}, A["id"])
    t1 = t.get("id")
    en_b = next((x for x in mis(B["id"]) if x.get("id") == t1), {})
    aviso = ultimo(directo, B["id"])
    ver("CAS-TAR-01", "Ana delega una tarea a Beto", "201; estado pending; Beto la ve; aviso en el chat directo con el título", f"{c} estado {t.get('estado')}; Beto la ve: {bool(en_b)}; aviso: '{aviso.get('texto')}' (tarea vinculada: {aviso.get('task_id') == t1})",
        c == 201 and t.get("estado") == "pending" and bool(en_b) and "Comprar pan" in str(aviso.get("texto")) and aviso.get("task_id") == t1)
    ver("CAS-TAR-02", "fecha de vencimiento que devuelve la API", f"'{manana}', la misma que se envió", f"creación: {t.get('due_date')}; lista: {en_b.get('due_date')}", str(t.get("due_date")) == manana and str(en_b.get("due_date")) == manana)
    c, t = llamar("POST", "/tasks", {"titulo": "Regar las plantas", "assignee_group_id": GRUPO, "conversation_id": CONV_GRUPO}, A["id"])
    t2 = t.get("id")
    aviso = ultimo(CONV_GRUPO, C["id"])
    ver("CAS-TAR-03", "Ana delega una tarea al grupo", "201; la ven Beto y Caro; aviso en el chat del grupo", f"{c}; Beto: {any(x.get('id') == t2 for x in mis(B['id']))}; Caro: {any(x.get('id') == t2 for x in mis(C['id']))}; aviso: '{aviso.get('texto')}'",
        c == 201 and any(x.get("id") == t2 for x in mis(B["id"])) and any(x.get("id") == t2 for x in mis(C["id"])) and "Regar las plantas" in str(aviso.get("texto")))
    ver("CAS-TAR-03", "Dani (no es miembro) lista sus tareas", "no ve la tarea del grupo", f"la ve: {any(x.get('id') == t2 for x in mis(D['id']))}", not any(x.get("id") == t2 for x in mis(D["id"])))
    c, r = llamar("POST", "/tasks", {"titulo": "Sin destino", "conversation_id": directo}, A["id"])
    c2, r2 = llamar("POST", "/tasks", {"titulo": "Dos destinos", "assignee_user_id": B["id"], "assignee_group_id": GRUPO, "conversation_id": directo}, A["id"])
    ver("CAS-TAR-04", "tarea sin destinatario; tarea con persona y grupo a la vez", "400 en las dos", f"{c} {err(r)}; {c2} {err(r2)}", c == 400 and c2 == 400)
    c, r = llamar("POST", "/tasks", {"assignee_user_id": B["id"], "conversation_id": directo}, A["id"])
    c2, r2 = llamar("POST", "/tasks", {"titulo": "   ", "assignee_user_id": B["id"], "conversation_id": directo}, A["id"])
    ver("CAS-TAR-05", "tarea sin título; tarea con el título en blanco", "400 en las dos", f"{c} {err(r)}; {c2} {err(r2)}", c == 400 and c2 == 400)
    c, r = llamar("POST", "/tasks", {"titulo": "Fecha mala", "due_date": "2026-13-40", "assignee_user_id": B["id"], "conversation_id": directo}, A["id"])
    ver("CAS-TAR-05", "fecha de vencimiento 2026-13-40", "400", f"{c} {err(r)}", c == 400)
    c, r = llamar("POST", f"/tasks/{t2}/take", usuario=D["id"])
    ver("CAS-TAR-06", "Dani (no es miembro) toma la tarea del grupo", "404 o 403", f"{c} {err(r)}", c in (403, 404))
    c, r = llamar("PATCH", f"/tasks/{t2}/status", {"estado": "done"}, B["id"])
    ver("CAS-TAR-07", "Beto marca Hecha la tarea del grupo sin tomarla", "404 o 403: primero hay que tomarla", f"{c} {err(r)}", c in (403, 404))
    c, r = llamar("POST", f"/tasks/{t2}/take", usuario=B["id"])
    c2, r2 = llamar("POST", f"/tasks/{t2}/take", usuario=C["id"])
    aviso = ultimo(CONV_GRUPO, C["id"])
    ver("CAS-TAR-08", "Beto toma la tarea del grupo; después la quiere tomar Caro", "Beto 200, queda asignada a él; Caro 4xx", f"Beto {c}, taken_by es Beto: {r.get('taken_by') == B['id']}, estado {r.get('estado')}; Caro {c2} {err(r2)}", c == 200 and r.get("taken_by") == B["id"] and es_4xx(c2))
    ver("CAS-TAR-08", "aviso en el chat del grupo cuando Beto toma la tarea", "un mensaje que diga que Beto la tomó", f"último mensaje del grupo: '{aviso.get('texto')}'", aviso.get("task_id") == t2 and "Regar" not in str(aviso.get("texto")))
    c, r = llamar("PATCH", f"/tasks/{t1}/status", {"estado": "in_progress"}, B["id"])
    c2, r2 = llamar("PATCH", f"/tasks/{t1}/status", {"estado": "done"}, B["id"])
    aviso = ultimo(directo, A["id"])
    ver("CAS-TAR-09", "Beto pasa su tarea a En curso y a Hecha", "200 y 200; aviso de tarea terminada en el chat donde se delegó", f"{c} {r.get('estado')}; {c2} {r2.get('estado')}; aviso: '{aviso.get('texto')}'", c == 200 and c2 == 200 and r2.get("estado") == "done" and aviso.get("task_id") == t1 and "termin" in str(aviso.get("texto")).lower())
    c, r = llamar("PATCH", f"/tasks/{t1}/status", {"estado": "done"}, C["id"])
    c2, r2 = llamar("PATCH", f"/tasks/{t1}/status", {"estado": "pending"}, A["id"])
    ver("CAS-TAR-10", "Caro (ajena) cambia el estado; Ana (quien delegó) cambia el estado", "404 o 403 en las dos: solo quien recibe la tarea cambia el estado", f"Caro {c}; Ana {c2}", c in (403, 404) and c2 in (403, 404))
    c, r = llamar("PATCH", f"/tasks/{t1}/status", {"estado": "pending"}, B["id"])
    aviso = ultimo(directo, A["id"])
    ver("CAS-TAR-11", "Beto vuelve una tarea Hecha a Pendiente", "se registra el resultado y el aviso: el brief no define si se puede reabrir", f"{c} estado {r.get('estado')}; aviso en el chat: '{aviso.get('texto')}'", None)
    c, r = llamar("PATCH", f"/tasks/{t1}/status", {"estado": "cancelada"}, B["id"])
    ver("CAS-TAR-12", "estado que no existe", "400", f"{c} {err(r)}", c == 400)
    c, t = llamar("POST", "/tasks", {"titulo": "Vencida ayer", "due_date": ayer, "assignee_user_id": B["id"], "conversation_id": directo}, A["id"])
    t3 = t.get("id")
    visible = next((x.get("estado_visible") for x in mis(B["id"]) if x.get("id") == t3), None)
    llamar("PATCH", f"/tasks/{t3}/status", {"estado": "done"}, B["id"])
    hecha = next((x.get("estado_visible") for x in mis(B["id"]) if x.get("id") == t3), None)
    c, t = llamar("POST", "/tasks", {"titulo": "Vence hoy", "due_date": hoy.isoformat(), "assignee_user_id": B["id"], "conversation_id": directo}, A["id"])
    de_hoy = next((x.get("estado_visible") for x in mis(B["id"]) if x.get("id") == t.get("id")), None)
    ver("CAS-TAR-13", "tarea con vencimiento ayer; la misma ya Hecha; tarea que vence hoy", "overdue; done; pending", f"{visible}; {hecha}; {de_hoy}", visible == "overdue" and hecha == "done" and de_hoy == "pending")
    c, r = llamar("POST", f"/tasks/{t2}/remind", usuario=A["id"])
    aviso = ultimo(CONV_GRUPO, B["id"])
    c2, r2 = llamar("POST", f"/tasks/{t2}/remind", usuario=C["id"])
    ver("CAS-TAR-14", "Ana (quien delegó) manda un recordatorio; lo intenta Caro", "Ana 200 con aviso en el chat; Caro 404 o 403", f"Ana {c}, aviso '{aviso.get('texto')}'; Caro {c2}", c == 200 and "ecordatorio" in str(aviso.get("texto")) and c2 in (403, 404))
    # Destinos a los que quien delega no tiene acceso.
    c, ajeno = llamar("POST", "/groups", {"nombre": f"QA Ajeno {CORRIDA}"}, D["id"])
    conv_ajena = conv_de_grupo(D["id"], ajeno.get("id"))
    c, r = llamar("POST", "/tasks", {"titulo": "Tarea colada", "assignee_group_id": ajeno.get("id"), "conversation_id": conv_ajena}, A["id"])
    visto = ultimo(conv_ajena, D["id"])
    ver("CAS-TAR-15", "Ana delega una tarea a un grupo del que no es miembro", "403 o 404, y nada nuevo en el chat de ese grupo", f"{c} {err(r)}; último mensaje del grupo ajeno: '{visto.get('texto')}'", c in (403, 404) and not visto)
    c, r = llamar("POST", "/tasks", {"titulo": "Aviso cruzado", "assignee_user_id": B["id"], "conversation_id": conv_ajena}, A["id"])
    ver("CAS-TAR-15", "Ana delega a Beto y pone como chat de aviso el de un grupo ajeno", "4xx: el aviso va al chat directo con Beto", f"{c} {err(r)}", es_4xx(c))
    c, r = llamar("POST", "/tasks", {"titulo": "A nadie", "assignee_user_id": str(uuid.uuid4()), "conversation_id": directo}, A["id"])
    ver("CAS-TAR-16", "delegar a un usuario que no existe", "4xx con mensaje claro", f"{c} {err(r)}", es_4xx(c))
    c, r = llamar("POST", f"/tasks/{uuid.uuid4()}/take", usuario=A["id"])
    c2, r2 = llamar("POST", "/tasks/no-es-un-uuid/take", usuario=A["id"])
    ver("CAS-ERR-01", "tomar una tarea que no existe; tomar con un id que no es UUID", "404; 4xx", f"{c}; {c2} {err(r2)}", c == 404 and es_4xx(c2))


# ------------------------------------------------------------------ voz y push
def voz():
    c, canales = llamar("GET", f"/groups/{GRUPO}/voice", usuario=A["id"])
    ver("CAS-VOZ-01", "canales de voz de un grupo recién creado", "al menos un canal: el brief pide canales de voz dentro de cada grupo", f"{c} {len(canales) if isinstance(canales, list) else canales} canales", c == 200 and len(canales) >= 1)
    c, canal = llamar("POST", f"/groups/{GRUPO}/voice", {"nombre": "Sala QA"}, B["id"])
    cid = canal.get("id")
    ver("CAS-VOZ-02", "Beto (miembro) crea un canal de voz", "201", f"{c} {canal.get('nombre')}", c == 201)
    c, r = llamar("POST", f"/voice/{cid}/join", usuario=B["id"])
    ver("CAS-VOZ-03", "Beto entra al canal", "200 con el token o los datos para conectarse al audio (LiveKit)", f"{c}; campos: {sorted(r.keys()) if isinstance(r, dict) else r}", c == 200 and any("token" in k or "url" in k for k in r))
    c, canales = llamar("GET", f"/groups/{GRUPO}/voice", usuario=A["id"])
    sala = next((x for x in canales if x.get("id") == cid), {}) if isinstance(canales, list) else {}
    ver("CAS-VOZ-04", "Ana consulta quién está en el canal", "Beto figura como participante, sin silenciar", f"participantes: {[(p.get('nombre'), p.get('muted')) for p in sala.get('participants', [])]}", len(sala.get("participants", [])) == 1 and sala["participants"][0].get("muted") is False)
    c, r = llamar("PATCH", f"/voice/{cid}/mute", {"muted": True}, B["id"])
    c2, r2 = llamar("PATCH", f"/voice/{cid}/mute", {"muted": True}, A["id"])
    ver("CAS-VOZ-05", "Beto se silencia; Ana, que no entró, se silencia", "200 con muted true; 404", f"{c} muted {r.get('muted')}; {c2}", c == 200 and r.get("muted") is True and c2 == 404)
    c, r = llamar("POST", f"/voice/{cid}/join", usuario=D["id"])
    c2, r2 = llamar("GET", f"/groups/{GRUPO}/voice", usuario=D["id"])
    ver("CAS-VOZ-06", "Dani (no es miembro) entra al canal y lista los canales", "403 en los dos", f"{c}; {c2}", c == 403 and c2 == 403)
    c, r = llamar("DELETE", f"/voice/{cid}/leave", usuario=B["id"])
    c2, r2 = llamar("DELETE", f"/voice/{cid}/leave", usuario=B["id"])
    ver("CAS-VOZ-07", "Beto sale del canal; sale otra vez", "204; 404", f"{c}; {c2}", c == 204 and c2 == 404)
    llamar("POST", f"/voice/{cid}/join", usuario=C["id"])
    llamar("DELETE", f"/groups/{GRUPO}/members/{C['id']}", usuario=A["id"])
    c, canales = llamar("GET", f"/groups/{GRUPO}/voice", usuario=A["id"])
    sala = next((x for x in canales if x.get("id") == cid), {}) if isinstance(canales, list) else {}
    ver("CAS-VOZ-08", "Caro está en el canal y la sacan del grupo", "deja de figurar en el canal", f"participantes: {[p.get('nombre') for p in sala.get('participants', [])]}", sala.get("participants") == [])
    llamar("POST", f"/groups/{GRUPO}/members", {"user_id": C["id"]}, A["id"])


def push():
    destino = f"https://push.example/qa/{CORRIDA}"
    cuerpo = {"endpoint": destino, "keys": {"p256dh": "clave-publica-de-prueba", "auth": "dato-de-prueba"}}
    c, r = llamar("POST", "/push/subscriptions", cuerpo, A["id"])
    ver("CAS-PUS-01", "Ana registra una suscripción push", "201", f"{c} {err(r)}", c == 201)
    c, r = llamar("POST", "/push/subscriptions", {"endpoint": destino}, A["id"])
    ver("CAS-PUS-02", "suscripción sin claves", "400", f"{c} {err(r)}", c == 400)
    c, r = llamar("POST", "/push/subscriptions", cuerpo, B["id"])
    c2, r2 = llamar("DELETE", "/push/subscriptions/" + urllib.request.quote(destino, safe=""), usuario=A["id"])
    ver("CAS-PUS-03", "Beto registra la misma suscripción que ya era de Ana; después Ana la da de baja", "4xx para Beto: no se queda con la suscripción de otro; Ana 204", f"Beto {c}; baja de Ana {c2} {err(r2)}", es_4xx(c) and c2 == 204)
    c, r = llamar("DELETE", "/push/subscriptions/" + urllib.request.quote(destino, safe=""), usuario=B["id"])
    ver("CAS-PUS-04", "dar de baja una suscripción con la dirección completa en la ruta", "204 o 404, nunca un error de ruta", f"{c} {err(r)}", c in (204, 404))


def errores():
    c, r = llamar("GET", "/no-existe", usuario=A["id"])
    ver("CAS-ERR-02", "ruta que no existe", "404", f"{c}", c == 404)
    c, r = llamar("POST", "/groups", usuario=A["id"], crudo=b"{esto no es json")
    ver("CAS-ERR-02", "cuerpo que no es JSON", "400", f"{c} {err(r)}", c == 400)
    c, r = llamar("GET", "/groups", usuario="' OR 1=1 --")
    ver("CAS-ERR-03", "x-user-id con texto de inyección SQL", "4xx y ningún dato", f"{c} {err(r)}", es_4xx(c))
    c, r = llamar("GET", "/tasks", usuario=str(uuid.uuid4()))
    ver("CAS-ERR-03", "listar tareas con un id de usuario que no existe", "401 o 404", f"{c} {r if not isinstance(r, list) else str(len(r)) + ' tareas'}", c in (401, 404))


for nombre, f in (("perfiles", perfiles), ("contactos", contactos), ("grupos", grupos), ("chat", chat), ("tareas", tareas), ("voz", voz), ("push", push), ("errores", errores)):
    bloque(nombre, f)
print("######## FIN")
