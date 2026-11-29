import { apiRequest, authTokenOfCurrentUser } from '../support/api'

/**
 * El borde de permisos de US #7, que es lo que ninguna otra spec mira: el lado del invitado.
 *
 * La dueña (usuario A) crea dos snippets por API y comparte solo uno con nivel `READ`. Despues el
 * invitado (usuario B) entra por la interfaz y se verifica que puede leer (abrir el detalle, correr
 * un test case, formatear, descargar) y que la interfaz le bloquea las escrituras (guardar, compartir,
 * borrar, editar tests) y el backend las rechaza con 403 si se piden igual.
 *
 * IMPORTANTE: los tests del invitado necesitan `AUTH0_PASSWORD_B` en el `.env` de `snippet-ui`.
 * Si faltan las credenciales de B, se saltea la spec.
 *
 * El setup inicia sesión como B y espera el registro de su perfil antes de compartir.
 */
describe('Permisos de un invitado con solo lectura (US #7)', () => {
  const timestamp = Date.now()
  const snippetCompartido = `Guest E2E Compartido ${timestamp}`
  const snippetPrivado = `Guest E2E Privado ${timestamp}`
  const nombreDelCaso = `Guest E2E Caso ${timestamp}`
  const contenidoOriginal = 'let answer: number = 42;\nprintln(answer);'

  const usuarioB = Cypress.env('AUTH0_USERNAME_B') as string | undefined
  const passwordB = Cypress.env('AUTH0_PASSWORD_B') as string | undefined

  let snippetCompartidoId: string

  type SnippetCreado = { id: string }

  const esperarTitulo = () =>
      cy.get('.MuiTypography-h6', { timeout: 15000 }).should('have.text', 'Printscript')

  /** Alta por API: el setup no necesita la interfaz y asi no se gastan 20 s en tipear codigo. */
  const crearSnippet = (token: string, nombre: string, contenido: string) =>
      apiRequest({
        method: 'POST',
        url: '/api/snippets',
        token,
        body: {
          name: nombre,
          language: 'printscript',
          version: '1.1',
          content: contenido,
          description: 'Snippet del setup de la spec de permisos',
        },
      }).then((response) => {
        expect(response.status, `alta de ${nombre}`).to.eq(201)
        return response.body as unknown as SnippetCreado
      })

  const abrirDetalleCompartido = () => {
    cy.get('[data-testid="search-snippet-input"]').clear().type(snippetCompartido)
    cy.contains(snippetCompartido, { timeout: 15000 }).click()
    // El aviso de solo lectura suma altura al detalle: con la ventana chica de Cypress el editor
    // queda bajo el pliegue del drawer, así que se lo trae a la vista antes de mirarlo.
    cy.get('#snippet-detail-editor', { timeout: 15000 }).scrollIntoView().should('be.visible')
  }

  before(function () {
    if (!usuarioB || !passwordB) {
      cy.log('Faltan AUTH0_USERNAME_B o AUTH0_PASSWORD_B para la spec de permisos')
      this.skip()
      return
    }

    cy.loginToAuth0(usuarioB, passwordB)
    cy.intercept('PUT', '/api/users/me').as('registrarInvitado')
    cy.visit('/')

    cy.wait('@registrarInvitado', { responseTimeout: 15000 }).then(({ response }) => {
      expect(response?.statusCode, 'registro del invitado en el directorio').to.eq(200)
      const targetUserId = response?.body.id as string
      expect(targetUserId, 'id del invitado registrado').to.be.a('string').and.not.be.empty

      cy.loginToAuth0()
      cy.visit('/')
      esperarTitulo()

      authTokenOfCurrentUser().then((token) => {
        crearSnippet(token, snippetCompartido, contenidoOriginal).then(({ id }) => {
          snippetCompartidoId = id

          apiRequest({
            method: 'POST',
            url: `/api/snippets/${id}/test-cases`,
            token,
            body: { name: nombreDelCaso, inputs: [], expectedOutputs: ['42'] },
          }).then((response) => {
            expect(response.status, 'alta del caso de prueba del invitado').to.eq(201)
          })

          apiRequest({
            method: 'POST',
            url: `/api/permissions/${id}/share`,
            token,
            body: { targetUserId, level: 'READ' },
          }).then((response) => {
            expect(response.status, 'compartir el snippet con el invitado').to.eq(200)
            expect(response.body).to.have.property('level', 'READ')
          })
        })

        crearSnippet(token, snippetPrivado, 'let secreto: string = "solo de A";\nprintln(secreto);')
      })
    })
  })

  it('la dueña ve el snippet compartido en su propio listado', () => {
    cy.loginToAuth0()
    cy.visit('/')
    esperarTitulo()

    cy.get('[data-testid="search-snippet-input"]').clear().type(snippetCompartido)
    cy.contains('[data-testid="snippet-row"]', snippetCompartido, { timeout: 15000 })
        .should('be.visible')
  })

  describe('Sesión del invitado con permiso de solo lectura', () => {
    beforeEach(() => {
      cy.loginToAuth0(usuarioB, passwordB)
      cy.visit('/')
      esperarTitulo()
    })

    it('ve el snippet compartido en su listado con el nombre de la dueña como autora y abre el detalle', () => {
      cy.get('[data-testid="search-snippet-input"]').clear().type(snippetCompartido)
      cy.contains('[data-testid="snippet-row"]', snippetCompartido, { timeout: 15000 })
          .should('not.contain.text', 'auth0|')
          .click()

      // El identificador del editor esta sobre el <textarea> real (prop `textareaId` de
      // react-simple-code-editor), asi que el contenido se verifica con `have.value`.
      cy.get('#snippet-detail-editor', { timeout: 15000 })
          .scrollIntoView()
          .should('be.visible')
          .and('have.value', 'let answer: number = 42;\nprintln(answer);')
      cy.get('[data-testid="close-drawer-button"]').click()
    })

    it('la interfaz no le ofrece editar: avisa que es de solo lectura y bloquea guardar, subir archivo y el nombre', () => {
      abrirDetalleCompartido()

      // abrirDetalleCompartido deja el editor a la vista y el aviso queda arriba, fuera de la ventana.
      cy.get('[data-testid="read-only-alert"]').scrollIntoView().should('be.visible')
      cy.get('[data-testid="save-button"]').should('be.disabled')
      cy.get('[data-testid="load-file-button"]').should('be.disabled')
      cy.get('[data-testid="snippet-name-input"]').should('be.disabled')
      cy.get('#snippet-detail-editor').should('have.attr', 'readonly')

      cy.get('[data-testid="close-drawer-button"]').click()
    })

    it('la interfaz no le ofrece compartir ni borrar porque no es la dueña', () => {
      abrirDetalleCompartido()

      cy.get('[data-testid="share-button"]').should('be.disabled')
      cy.get('[data-testid="delete-button"]').should('be.disabled')

      cy.get('[data-testid="close-drawer-button"]').click()
    })

    it('en el modal de tests no puede crear ni borrar casos, solo correrlos', () => {
      abrirDetalleCompartido()

      cy.get('[data-testid="test-button"]').click()
      cy.contains('Test snippet').should('be.visible')
      cy.get('[data-testid="add-test-case-button"]').should('not.exist')
      cy.contains('.MuiTab-root', nombreDelCaso, { timeout: 15000 }).click()
      cy.get('[data-testid="test-case-remove-button"]').should('not.exist')
      cy.get('[data-testid="test-case-save-button"]').should('be.disabled')
      cy.get('[data-testid="test-case-run-button"]').should('not.be.disabled')

      cy.get('body').type('{esc}')
      cy.get('[data-testid="close-drawer-button"]').click()
    })

    // La interfaz ya no manda estas escrituras, pero el permiso lo decide el backend: si alguien
    // las manda igual (otra UI, curl) tienen que volver 403 y no cambiar nada.
    it('el backend rechaza con 403 editar, compartir y borrar aunque se las pida directo', () => {
      authTokenOfCurrentUser().then((token) => {
        apiRequest({
          method: 'PUT',
          url: `/api/snippets/${snippetCompartidoId}`,
          token,
          body: { content: 'println("cambio del invitado");' },
        }).then((response) => {
          expect(response.status, 'editar como invitado').to.eq(403)
          expect((response.body as { message?: string }).message).to.contain('Not allowed to edit this snippet')
        })

        apiRequest({
          method: 'POST',
          url: `/api/permissions/${snippetCompartidoId}/share`,
          token,
          body: { targetUserId: 'auth0|cualquiera', level: 'READ' },
        }).then((response) => {
          expect(response.status, 'compartir como invitado').to.eq(403)
        })

        apiRequest({ method: 'DELETE', url: `/api/snippets/${snippetCompartidoId}`, token }).then((response) => {
          expect(response.status, 'borrar como invitado').to.eq(403)
          expect((response.body as { message?: string }).message).to.contain('Only the owner can delete this snippet')
        })

        apiRequest({ method: 'GET', url: `/api/snippets/${snippetCompartidoId}/content`, token }).then((response) => {
          expect(response.status, 'lectura del contenido como invitado').to.eq(200)
          const guardado = (response.body as unknown as { content: string }).content
          expect(guardado, 'el contenido guardado no cambió').to.eq(contenidoOriginal)
        })
      })
    })

    it('la lectura sí está permitida: descarga, formatea y corre el test case de la dueña', () => {
      abrirDetalleCompartido()

      cy.get('[data-testid="download-button"]').click()
      cy.get('[data-testid="download-original"]')
          .should('have.attr', 'download')
          .and('include', '.prs')
      cy.get('body').type('{esc}')

      cy.intercept('POST', '/api/snippets/*/format').as('formatearSnippet')
      cy.get('[data-testid="format-button"]').click()
      cy.wait('@formatearSnippet').its('response.statusCode').should('eq', 200)

      cy.get('[data-testid="test-button"]').click()
      cy.contains('Test snippet').should('be.visible')
      cy.contains('.MuiTab-root', nombreDelCaso, { timeout: 15000 }).click()

      cy.intercept('POST', '/api/snippets/*/test-cases/*/run').as('correrCaso')
      cy.get('[data-testid="test-case-run-button"]').click()
      cy.wait('@correrCaso').its('response.statusCode').should('eq', 200)
      cy.get('[data-testid="test-case-result-pass"]', { timeout: 15000 }).should('be.visible')

      cy.get('body').type('{esc}')
      cy.get('[data-testid="close-drawer-button"]').click()
    })

    it('no ve el snippet de la dueña que nunca le fue compartido', () => {
      cy.intercept('GET', '/api/snippets*').as('listarSnippets')
      cy.get('[data-testid="search-snippet-input"]').clear().type(snippetPrivado)
      cy.wait('@listarSnippets', { timeout: 15000 })

      cy.contains(snippetPrivado).should('not.exist')
      cy.get('[data-testid="snippet-row"]').should('have.length', 0)
    })
  })
})
