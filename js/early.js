/* PDF·MIX — impostazioni da applicare prima che la pagina si disegni
   (tema scelto e modalità anonima), così al caricamento non si vede un cambio di aspetto.
   È un file a parte perché la regola di sicurezza della pagina non permette script scritti dentro l'HTML. */
(function(){
  try{
    var s=JSON.parse(localStorage.getItem("pdfmix")||"{}");
    if(s.theme&&s.theme!=="auto")document.documentElement.setAttribute("data-theme",s.theme);
    if(localStorage.getItem("pdfmix_anon")==="1")document.documentElement.classList.add("anon-on");
  }catch(e){}
})();
