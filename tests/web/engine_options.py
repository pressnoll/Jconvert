"""Exercise retained engine APIs without restoring removed product controls."""

def install_engine_options(page):
    page.add_init_script("""(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...rest) {
        if (message?.action === 'convert') {
          message = {...message, options: {...message.options, ...window.testEngineOptions}};
        }
        return send.call(this, message, ...rest);
      };
    })();""")

def set_engine_options(page, **options):
    page.evaluate('(options) => { window.testEngineOptions = options; }', options)
