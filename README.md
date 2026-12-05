<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="marca/logo-oscuro.svg">
    <img src="marca/logo-claro.svg" alt="Jared Manzana" height="64">
  </picture>
</p>

# Software Restaurante

Proyecto temporal: cuestionario para la reunión virtual con el cliente, antes de definir el alcance del sistema de administración del restaurante.

## Preguntas para el cliente

### Negocio
1. ¿En qué régimen tributario está? (NRUS, RER, RMT o General)
2. ¿Para quién es la página? (mesera, cocina, caja, dueño)
3. ¿Cuántos trabajadores tiene?
4. ¿Cómo es el paso a paso desde que llega un cliente hasta que se va?

### Ventas y pagos
5. ¿Qué métodos de pago acepta? (efectivo, Yape, Plin, tarjeta)
6. ¿Habrá descuentos, promociones o cobro por táper?
7. ¿Los clientes pueden pedir fiado?

### Pedidos
8. ¿Tiene delivery? Si tiene, ¿cómo funciona?
9. ¿Recibe pedidos por WhatsApp?

### Facturación y control
10. ¿Necesita emitir facturas o boletas electrónicas?
11. ¿Quiere registrar gastos o solo los ingresos?
12. ¿Quiere llevar stock de los productos extra a la venta? (gaseosas, cervezas, etc.)

### Equipos
13. ¿Qué dispositivos tienen? (celulares, tablet, PC o laptop)
14. ¿Qué impresora tienen? Marca, modelo, si es USB o Bluetooth y si es de tickets.

## Formulario

El cliente responde en **https://jaredstudios.github.io/Software-Restaurante/** (con el link que incluye su código).
Al enviar, las respuestas se suben solas a un repo privado y el formulario ya no acepta otro envío.

- `index.html`: el formulario.
- `config.js`: dirección del puente.
- `puente/worker.js`: el puente de Cloudflare, que guarda el token de GitHub y sube las respuestas.
