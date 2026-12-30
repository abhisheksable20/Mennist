import PostItem from './PostItem'
import { CardSkeletons } from './LoadingSkeleton/Skeletons'

// This component will show the similar posts to the user
function ShowSimilarPosts(props) {
    const { similarPosts, isLoading } = props;
    return (
        <div className="similar-posts-section">
            {isLoading ? (
                <>
                    <h4 className="post-title mb-4">Similar Posts</h4>

                    <CardSkeletons count={3} />
                </>
            ) : similarPosts.length > 0 ? (
                <div>
                    <h4 className="post-title mb-4">Similar Posts</h4>
                    <div className="row g-3 g-sm-4">
                        {
                            similarPosts.map((post) => {
                                return <PostItem key={post.id} post={post} />
                            })
                        }
                    </div>
                </div>
            ) : null}
        </div>
    )
}

export default ShowSimilarPosts
