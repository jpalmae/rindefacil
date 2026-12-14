// Distribución legacy de pdfjs-dist (módulo, worker y decodificadores de escaneos).
// Solo se descarga al visualizar un PDF, desde el mismo origen que la aplicación.
const pdfAssets = new URL('../vendor/pdfjs-6.5.438/', document.currentScript.src);

function receiptPdf(thumbnail = false) {
    // Mantener los objetos de PDF.js fuera de los proxies reactivos de Alpine.
    let task, renderTask, documentPdf;
    let revision = 0;

    function release() {
        revision++;
        renderTask?.cancel();
        task?.destroy();
        task = renderTask = documentPdf = null;
    }

    return {
        pageNumber: 1,
        pageCount: 0,
        zoom: 100,
        loading: true,
        error: '',
        destroy: release,

        async loadPdf(source) {
            release();
            if (!source) return;
            const current = revision;
            this.loading = true;
            this.error = '';
            this.zoom = 100;
            this.pageCount = 0;
            try {
                const pdfjs = await import(`${pdfAssets}pdf.min.mjs`);
                // Un PDF recién seleccionado aún no tiene URL en el servidor.
                const input = source instanceof Blob ? { data: await source.arrayBuffer() } : { url: source };
                if (current !== revision) return;
                pdfjs.GlobalWorkerOptions.workerSrc = `${pdfAssets}pdf.worker.min.mjs`;
                task = pdfjs.getDocument({ ...input, wasmUrl: `${pdfAssets}wasm/`, useWorkerFetch: true });
                const pdf = await task.promise;
                if (current !== revision) return;
                documentPdf = pdf;
                this.pageCount = pdf.numPages;
                await this.showPage(1);
                if (thumbnail && current === revision) release();
            } catch (err) {
                if (current !== revision) return;
                release();
                this.loading = false;
                this.error = err.name === 'PasswordException'
                    ? 'Este PDF requiere contraseña.'
                    : 'No se pudo cargar la vista previa del PDF.';
            }
        },

        async showPage(number) {
            if (!documentPdf || number < 1 || number > this.pageCount) return;
            const current = revision;
            this.loading = true;
            this.error = '';
            this.pageNumber = number;
            try {
                const page = await documentPdf.getPage(number);
                if (current !== revision) return;
                const canvas = this.$refs.pdfCanvas;
                const area = canvas.parentElement;
                const { width, height } = page.getViewport({ scale: 1 });
                // Un PDF en caché puede llegar antes de que x-show abra el modal.
                const displayWidth = area.clientWidth || document.documentElement.clientWidth;
                // Una sola página en memoria. Reservar resolución para ampliar sin
                // exceder el límite de canvas del teléfono en comprobantes largos.
                const scale = Math.min(
                    displayWidth * (thumbnail ? 1.5 : 3) / width,
                    8192 / Math.max(width, height),
                    Math.sqrt(6000000 / (width * height))
                );
                const viewport = page.getViewport({ scale });
                canvas.width = Math.ceil(viewport.width);
                canvas.height = Math.ceil(viewport.height);
                area.scrollTop = area.scrollLeft = 0;
                renderTask = page.render({ canvas, viewport });
                await renderTask.promise;
                page.cleanup();
            } catch (err) {
                if (current === revision) this.error = 'No se pudo mostrar esta página.';
            } finally {
                if (current === revision) {
                    renderTask = null;
                    this.loading = false;
                }
            }
        }
    };
}
