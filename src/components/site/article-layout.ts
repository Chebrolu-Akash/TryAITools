// One centred frame for every article page (blog posts, guest articles, AI News): the hero (title, metadata) and the
// body share it, so both side margins are equal and the text starts where the title starts. 56rem matches the frame
// AI News articles always used; on tablets and phones it is the screen width minus the page padding.
export const ARTICLE_FRAME = "mx-auto w-full max-w-4xl page-x";
